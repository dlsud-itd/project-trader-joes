import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  linkedSignal,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { finalize, map } from 'rxjs';
import {
  AiScreening,
  AiScreeningsService,
  FIT_TIER_LABEL,
  FitTier,
  fitTier,
  ScreeningStatus,
} from '../../core/ai-screenings';
import { apiErrorMessage } from '../../core/api/api-error';
import { autoRefresh } from '../../core/auto-refresh';
import {
  ApplicationRow,
  ApplicationsService,
  KanbanStage,
  RejectReason,
  waitingDays,
  StageUpdate,
  BulkMoveResult,
  BulkMoveService,
} from '../../core/applications';
import { UserRole } from '../../core/auth/auth.models';
import { ScheduleInterviewResponse } from '../../core/interviews';
import { AuthService } from '../../core/auth/auth.service';
import { FitScoreBadge } from '../../shared/fit-score-badge';
import { RatingAverageBadge } from '../../shared/rating-average';
import { Pager, pageOf } from '../../shared/pager';
import {
  ApplicantCompare,
  COMPARE_PARAM,
  compareParam,
  MAX_COMPARE,
  MIN_COMPARE,
  parseCompareIds,
  pickRows,
  sharedPosting,
} from './applicant-compare';
import { ApplicantDetail } from './applicant-detail';
import {
  ApplicantQuery,
  clearFilters,
  DEFAULT_QUERY,
  filterParamsKey,
  matchesQuery,
  postingOptions,
  queryFromParams,
  SearchToolbar,
  sortApplications,
} from './applicant-search';
import { ApplicationsBoard, StageMove } from './applications-board';
import { ApplicationsView, VIEW_PARAM } from './applications-view';
import { initials } from './initials';
import { ScheduleQueue, ScheduleQueueResult } from './schedule-queue';
import { ViewPurpose } from './view-purpose';
import { ViewToggle } from './view-toggle';

/** Quick filters: every applicant, a fit tier, or not scored yet. */
export type FitFilter = 'all' | FitTier | 'unscored';

/** Shown when a stage change could not be saved; the card moves back. */
export const moveFailedMessage = ({ row, stage }: StageMove): string =>
  `Could not move ${row.full_name} to ${stage}. Try again.`;

/** Which quick filter an application falls under. */
export function fitGroup(row: ApplicationRow): Exclude<FitFilter, 'all'> {
  const s = row.screening;
  const isScored = s?.status === ScreeningStatus.COMPLETED;
  if (!isScored || s?.fit_score == null) return 'unscored';
  return fitTier(s.fit_score);
}

/** Rows per page in the List view. */
const LIST_PAGE_SIZE = 20;

const LOAD_FAILED_MESSAGE = 'Could not load applicants.';
export const SCORE_FAILED_MESSAGE = 'Could not score this resume. Try again.';
export const NO_RESUME_MESSAGE =
  'This applicant has not uploaded a resume yet, so it cannot be scored.';

/**
 * Applications across all postings, with their AI fit scores
 * (WBS 4.3.3.2, 4.4). The List view shows the score breakdown for the picked
 * applicant; the Board view groups applicants by pipeline stage, where
 * managers drag them between stages (WBS 4.4.2, 4.4.3). Both views share
 * the search, filters, two-level sort, and quick filters (WBS 4.5.1.1).
 * Ticking applicants and pressing Compare opens them side by side in the
 * page, with Back to list (WBS 4.5.3.1).
 */
@Component({
  selector: 'app-applications',
  host: {
    '[style.--stuck-bottom.px]': 'stuckBottom()',
    // The compare bar floats at the bottom; the detail panel ends above it.
    '[class.has-picks]': 'picked().length > 0',
  },
  imports: [
    DatePipe,
    NgTemplateOutlet,
    FitScoreBadge,
    RatingAverageBadge,
    ApplicantCompare,
    ApplicantDetail,
    ApplicationsBoard,
    Pager,
    ScheduleQueue,
    SearchToolbar,
    ViewPurpose,
    ViewToggle,
  ],
  templateUrl: './applications.html',
  styleUrl: './applications.scss',
})
export class Applications implements OnInit {
  private readonly applicationsApi = inject(ApplicationsService);
  private readonly screeningsApi = inject(AiScreeningsService);
  private readonly bulkApi = inject(BulkMoveService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly detail = viewChild<ElementRef<HTMLElement>>('detail');
  private readonly stuck = viewChild<ElementRef<HTMLElement>>('stuck');
  private readonly scheduleQueue = viewChild(ScheduleQueue);
  /**
   * Where the sticky title and filters end, from the top of the window.
   * The column row and the side panel stick just below it.
   */
  protected readonly stuckBottom = signal(0);

  protected readonly ApplicationsView = ApplicationsView;
  protected readonly view = toSignal(
    this.route.queryParamMap.pipe(
      map((params: ParamMap) =>
        params.get(VIEW_PARAM) === ApplicationsView.BOARD
          ? ApplicationsView.BOARD
          : ApplicationsView.LIST,
      ),
    ),
    { initialValue: ApplicationsView.LIST },
  );
  /**
   * Managers and recruiters both move applicants. Recruiters only see the
   * postings they are assigned to, and the API checks that too.
   */
  protected readonly canMove = computed(
    () =>
      this.auth.hasRole(UserRole.MANAGER) ||
      this.auth.hasRole(UserRole.RECRUITER),
  );
  /** Making an offer is the recruitment manager's call. */
  protected readonly canOffer = computed(() =>
    this.auth.hasRole(UserRole.MANAGER),
  );
  /** Applications with a stage change still saving. */
  protected readonly moving = signal<ReadonlySet<number>>(new Set());

  /** Ids in `?compare=`; the compare view shows while there are any. */
  protected readonly compareIds = toSignal(
    this.route.queryParamMap.pipe(
      map((params: ParamMap) => parseCompareIds(params.get(COMPARE_PARAM))),
    ),
    { initialValue: [] },
  );
  protected readonly isComparing = computed(() => this.compareIds().length > 0);
  /** Ticked applicants, in the order they were ticked. */
  protected readonly picked = signal<readonly number[]>([]);
  protected readonly compared = computed(() =>
    pickRows(this.rows(), this.compareIds()),
  );
  protected readonly minCompare = MIN_COMPARE;
  protected readonly maxCompare = MAX_COMPARE;
  protected readonly isPickFull = computed(
    () => this.picked().length >= MAX_COMPARE,
  );
  /**
   * The job of the first ticked applicant. Scores are measured per job, so
   * only applicants of this posting can be ticked with them.
   */
  protected readonly pickedPosting = computed(() =>
    sharedPosting(pickRows(this.rows(), this.picked().slice(0, 1))),
  );

  protected readonly rows = signal<ApplicationRow[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  /** Why the last Score / Re-score could not run (not a failed screening). */
  protected readonly actionError = signal<string | null>(null);
  /** True while a manager's bulk move is saving. */
  protected readonly isBulkMoving = signal(false);
  /** Scores made before a manager changed the posting's requirements. */
  protected readonly outdatedCount = computed(
    () =>
      this.rows().filter((r: ApplicationRow) => r.screening_outdated).length,
  );
  protected readonly isRescoring = signal(false);
  /** What a bulk move did, e.g. "Moved 4 to Rejected. 1 couldn't move: …". */
  protected readonly bulkNotice = signal<string | null>(null);
  /** Search, filters, and sort from the toolbar. */
  protected readonly search = signal<ApplicantQuery>(DEFAULT_QUERY);
  protected readonly filter = signal<FitFilter>('all');
  protected readonly selectedId = signal<number | null>(null);
  /** Applications with a screening in flight. */
  protected readonly scoring = signal<ReadonlySet<number>>(new Set());

  protected readonly postings = computed(() => postingOptions(this.rows()));

  /** Rows matching the search and filters, before the fit filter. */
  private readonly searched = computed(() => {
    const query = this.search();
    const now = new Date();
    return this.rows().filter((r: ApplicationRow) =>
      matchesQuery(r, query, now),
    );
  });

  protected readonly filters = computed(() => {
    const counts: Record<FitFilter, number> = {
      all: 0,
      [FitTier.STRONG]: 0,
      [FitTier.POSSIBLE]: 0,
      [FitTier.WEAK]: 0,
      unscored: 0,
    };
    for (const row of this.searched()) {
      counts.all++;
      counts[fitGroup(row)]++;
    }
    return [
      { id: 'all', label: 'All', count: counts.all },
      ...Object.values(FitTier).map((tier: FitTier) => ({
        id: tier,
        label: FIT_TIER_LABEL[tier],
        count: counts[tier],
      })),
      { id: 'unscored', label: 'Not scored', count: counts.unscored },
    ] satisfies { id: FitFilter; label: string; count: number }[];
  });

  /** The shown applicants' ids, so the profile can step to the next one. */
  protected readonly visibleIds = computed(() =>
    this.visible().map((row: ApplicationRow) => row.id),
  );
  protected readonly visible = computed(() => {
    const f = this.filter();
    const list = this.searched().filter(
      (r) => f === 'all' || fitGroup(r) === f,
    );
    const { sort, thenBy } = this.search();
    return sortApplications(list, [sort, thenBy]);
  });

  protected readonly pageSize = LIST_PAGE_SIZE;
  /** The List view's page; back to 1 whenever the matches change. */
  protected readonly page = linkedSignal({
    source: () => [this.search(), this.filter()],
    computation: () => 1,
  });
  protected readonly pageRows = computed(() =>
    pageOf(this.visible(), this.page(), LIST_PAGE_SIZE),
  );

  protected readonly selected = computed(
    () => this.rows().find((r) => r.id === this.selectedId()) ?? null,
  );

  protected readonly initials = initials;
  protected readonly waitingDays = waitingDays;

  /** The filter params last applied, so switching views keeps your edits. */
  private appliedParamsKey = '';

  constructor() {
    autoRefresh(() => this.refresh());
    // A shared or refreshed compare link ticks the same applicants, so
    // Back to list keeps them picked.
    effect(() => {
      const ids = this.compareIds();
      if (ids.length) untracked(() => this.picked.set(ids));
    });
    // The filters wrap onto more rows on narrow screens, so measure them.
    effect((onCleanup) => {
      const el = this.stuck()?.nativeElement;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() =>
        this.stuckBottom.set(
          (parseFloat(getComputedStyle(el).top) || 0) + el.offsetHeight,
        ),
      );
      observer.observe(el);
      onCleanup(() => observer.disconnect());
    });
  }

  ngOnInit(): void {
    this.followFilterLinks();
    this.load();
  }

  /**
   * Links like /applications?stage=Interview (from the dashboard) start the
   * page with those filters. Only a new set of filter params is applied, so
   * switching between List and Board doesn't undo what the user changed.
   */
  private followFilterLinks(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params: ParamMap) => {
        const key = filterParamsKey(params);
        if (key === this.appliedParamsKey) return;
        this.appliedParamsKey = key;
        const query = queryFromParams(params, this.search());
        if (!query) return;
        this.search.set(query);
        this.filter.set('all');
      });
  }

  load(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.applicationsApi
      .list()
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list: ApplicationRow[]) => {
          this.rows.set(list);
          // Open the best match once the list is in.
          if (this.selected() === null) {
            this.selectedId.set(this.visible()[0]?.id ?? null);
          }
        },
        error: (err: unknown) =>
          this.loadError.set(apiErrorMessage(err, LOAD_FAILED_MESSAGE)),
      });
  }

  /**
   * Picks up changes from teammates in the background: new applicants, moves,
   * scores. Waits while a move, bulk move or rescore of yours is going, so
   * it can't undo what you just did.
   */
  private refresh(): void {
    if (
      this.isLoading() ||
      this.isBulkMoving() ||
      this.isRescoring() ||
      this.moving().size
    ) {
      return;
    }
    this.applicationsApi
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list: ApplicationRow[]) => {
          // Started a move while this was loading: its result wins.
          if (this.moving().size || this.isBulkMoving()) return;
          this.rows.set(list);
          this.loadError.set(null);
        },
        // A failed background check keeps the list showing.
        error: () => undefined,
      });
  }

  protected select(row: ApplicationRow): void {
    this.selectedId.set(row.id);
    // On narrow screens the panel sits below the list; bring it into view.
    queueMicrotask(() => {
      const panel = this.detail()?.nativeElement;
      if (panel && panel.getBoundingClientRect().top > window.innerHeight) {
        panel.scrollIntoView({ behavior: 'smooth' });
      }
    });
  }

  /** "Clear filters" when nothing matches: the toolbar and the fit chips. */
  protected clearAllFilters(): void {
    this.search.update(clearFilters);
    this.filter.set('all');
  }

  protected isScoring(id: number): boolean {
    return this.scoring().has(id);
  }

  /** Score resume / Re-score / Retry for one row. */
  protected score(row: ApplicationRow): void {
    if (this.isScoring(row.id)) return;
    this.actionError.set(null);
    if (!row.resume) {
      this.actionError.set(NO_RESUME_MESSAGE);
      return;
    }
    this.setScoring(row.id, true);

    this.screeningsApi
      .screenOrRetry(row.id, row.screening !== null, !!row.screening_outdated)
      .pipe(
        finalize(() => this.setScoring(row.id, false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (screening: AiScreening) =>
          this.rows.update((rows: ApplicationRow[]) =>
            rows.map((r: ApplicationRow) =>
              r.id === row.id
                ? { ...r, screening, screening_outdated: false }
                : r,
            ),
          ),
        error: (err: unknown) =>
          this.actionError.set(apiErrorMessage(err, SCORE_FAILED_MESSAGE)),
      });
  }

  protected isPicked(id: number): boolean {
    return this.picked().includes(id);
  }

  /** Can this applicant be ticked alongside the ones already ticked? */
  protected canPick(row: ApplicationRow): boolean {
    if (this.isPicked(row.id)) return true;
    const posting = this.pickedPosting();
    const isSameJob = !posting || posting.id === row.job_posting_id;
    return isSameJob && !this.isPickFull();
  }

  /** Ticks or unticks an applicant for Compare; up to four, one job. */
  protected togglePick(row: ApplicationRow): void {
    if (!this.canPick(row)) return;
    this.picked.update((ids: readonly number[]) => {
      if (ids.includes(row.id)) {
        return ids.filter((id: number) => id !== row.id);
      }
      return ids.length < MAX_COMPARE ? [...ids, row.id] : ids;
    });
  }

  protected clearPicks(): void {
    this.picked.set([]);
  }

  /** Opens the ticked applicants side by side (a new history entry). */
  protected openCompare(): void {
    if (this.picked().length < MIN_COMPARE) return;
    this.setCompare(this.picked());
  }

  protected closeCompare(): void {
    this.setCompare([]);
  }

  /** Drops one applicant from the open comparison and from the ticks. */
  protected removeFromCompare(id: number): void {
    const rest = this.compareIds().filter((other: number) => other !== id);
    this.picked.set(rest);
    this.setCompare(rest);
  }

  private setCompare(ids: readonly number[]): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [COMPARE_PARAM]: compareParam(ids) },
      queryParamsHandling: 'merge',
    });
  }

  protected setView(view: ApplicationsView): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        [VIEW_PARAM]: view === ApplicationsView.BOARD ? view : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /**
   * Moves the card straight away, then saves the new stage. If saving
   * fails, the card goes back to where it was and the error is shown.
   */
  /**
   * Moves several applicants at once (managers). The cards move when the
   * server answers; anyone it couldn't move stays put and is listed.
   */
  protected bulkMove(
    rows: ApplicationRow[],
    stage: KanbanStage,
    reason: RejectReason | null = null,
  ): void {
    if (this.isBulkMoving()) return;
    this.isBulkMoving.set(true);
    this.actionError.set(null);
    this.bulkNotice.set(null);
    this.bulkApi
      .move(
        rows.map((r: ApplicationRow) => r.id),
        stage,
        reason,
      )
      .pipe(
        finalize(() => this.isBulkMoving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (results: BulkMoveResult[]) => {
          for (const r of results) {
            if (r.ok) this.setStage(r.id, r.kanban_stage);
          }
          const failed = results.filter(
            (r): r is Extract<BulkMoveResult, { ok: false }> => !r.ok,
          );
          const moved = results.length - failed.length;
          const name = (id: number) =>
            rows.find((r: ApplicationRow) => r.id === id)?.full_name ??
            `#${id}`;
          const parts = [`Moved ${moved} to ${stage}.`];
          if (failed.length) {
            parts.push(
              `${failed.length} couldn't move: ` +
                failed.map((f) => `${name(f.id)} (${f.error})`).join('; '),
            );
          }
          this.bulkNotice.set(parts.join(' '));
          // Into Interview: schedule each one now, in board order.
          if (stage === KanbanStage.INTERVIEW) {
            const movedIds = new Set(
              results.filter((r) => r.ok).map((r) => r.id),
            );
            this.scheduleQueue()?.start(
              rows.filter(
                (r: ApplicationRow) => movedIds.has(r.id) && !r.next_interview,
              ),
            );
          }
        },
        error: (err: unknown) =>
          this.actionError.set(
            apiErrorMessage(
              err,
              'Could not move the selected applicants. Try again.',
            ),
          ),
      });
  }

  protected moveStage(move: StageMove): void {
    const { row, stage, reason } = move;
    if (this.moving().has(row.id)) return;
    this.actionError.set(null);
    const previous = row.kanban_stage;
    this.setStage(row.id, stage);
    this.moving.update((ids: ReadonlySet<number>) => toggle(ids, row.id, true));

    this.applicationsApi
      .updateStage(row.id, stage, reason)
      .pipe(
        finalize(() =>
          this.moving.update((ids: ReadonlySet<number>) =>
            toggle(ids, row.id, false),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (saved: StageUpdate) =>
          this.setStage(saved.id, saved.kanban_stage),
        error: (err: unknown) => {
          this.setStage(row.id, previous);
          this.actionError.set(apiErrorMessage(err, moveFailedMessage(move)));
        },
      });
  }

  /** The board booked an interview: the API moved them to Interview. */
  /**
   * Managers: rescore everyone whose posting requirements changed. It runs
   * in the background; the list reloads a little later to show new scores.
   */
  protected rescoreOutdated(): void {
    if (this.isRescoring()) return;
    this.isRescoring.set(true);
    this.actionError.set(null);
    this.screeningsApi
      .rescoreOutdated()
      .pipe(
        finalize(() => this.isRescoring.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ message, queued }) => {
          this.bulkNotice.set(
            queued
              ? `${message} New scores show up here as they finish; refresh in a minute.`
              : 'Nothing to rescore right now.',
          );
          // Hidden until the reload says otherwise, so it isn't pressed twice.
          this.rows.update((rows: ApplicationRow[]) =>
            rows.map((r: ApplicationRow) => ({
              ...r,
              screening_outdated: false,
            })),
          );
        },
        error: (err: unknown) =>
          this.actionError.set(
            apiErrorMessage(err, 'Could not start rescoring. Try again.'),
          ),
      });
  }

  /** The scheduling walkthrough ended: add how it went to the notice. */
  protected scheduleDone({ scheduled, left }: ScheduleQueueResult): void {
    const result = left
      ? `${scheduled} scheduled; ${left} still ${left === 1 ? 'needs' : 'need'} a time (use Schedule on the card).`
      : `All ${scheduled} scheduled.`;
    this.bulkNotice.update((n: string | null) =>
      n ? `${n} ${result}` : result,
    );
  }

  protected onInterviewScheduled(
    id: number,
    { kanban_stage, interview }: ScheduleInterviewResponse,
  ): void {
    this.rows.update((rows: ApplicationRow[]) =>
      rows.map((r: ApplicationRow) =>
        r.id === id ? { ...r, kanban_stage, next_interview: interview } : r,
      ),
    );
  }

  private setStage(id: number, stage: KanbanStage): void {
    this.rows.update((rows: ApplicationRow[]) =>
      rows.map((r: ApplicationRow) =>
        r.id === id ? { ...r, kanban_stage: stage } : r,
      ),
    );
  }

  private setScoring(id: number, isBusy: boolean): void {
    this.scoring.update((ids: ReadonlySet<number>) => toggle(ids, id, isBusy));
  }
}

/** A copy of `ids` with `id` added (on) or removed (off). */
function toggle(
  ids: ReadonlySet<number>,
  id: number,
  isOn: boolean,
): ReadonlySet<number> {
  const next = new Set(ids);
  if (isOn) next.add(id);
  else next.delete(id);
  return next;
}
