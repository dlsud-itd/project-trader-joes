import { DatePipe } from '@angular/common';
import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AiScreening, AiScreeningsService } from '../../core/ai-screenings';
import { apiErrorMessage } from '../../core/api/api-error';
import {
  ApplicationRow,
  ApplicationsService,
  KanbanStage,
  RejectReason,
  StageUpdate,
  moveConfirm,
} from '../../core/applications';
import { RejectReasonPicker } from '../../shared/reject-reason';
import { UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { ScheduleInterviewResponse } from '../../core/interviews';
import { RatingAverage } from '../../core/reviews';
import { FitScoreCard } from '../../shared/fit-score-card';
import { RatingAverageBadge } from '../../shared/rating-average';
import { ResumeViewer } from '../../shared/resume-viewer';
import {
  NO_RESUME_MESSAGE,
  SCORE_FAILED_MESSAGE,
} from '../applications/applications';
import { NOTIFIED_STAGES } from '../applications/applications-board';
import {
  DEFAULT_QUERY,
  sortApplications,
} from '../applications/applicant-search';
import { initials } from '../applications/initials';
import { ActivityLog } from './activity-log';
import { InterviewList } from './interview-list';
import { NotesAndRating } from './notes-and-rating';
import { RecommendationCard } from './recommendation-card';
import { StageTrack } from './stage-track';

const LOAD_FAILED_MESSAGE = 'Could not load this applicant.';

/** The main button in the header: the usual next step from each stage. */
const NEXT_STEP: Partial<
  Record<KanbanStage, { stage: KanbanStage; label: string }>
> = {
  [KanbanStage.APPLIED]: {
    stage: KanbanStage.SCREENING,
    label: 'Move to Screening',
  },
  [KanbanStage.SCREENING]: {
    stage: KanbanStage.INTERVIEW,
    label: 'Move to Interview',
  },
  [KanbanStage.INTERVIEW]: { stage: KanbanStage.OFFER, label: 'Move to Offer' },
  // Back into the pipeline where it makes sense to pick up again.
  [KanbanStage.DECLINED]: {
    stage: KanbanStage.OFFER,
    label: 'Reopen application',
  },
  [KanbanStage.REJECTED]: {
    stage: KanbanStage.SCREENING,
    label: 'Reopen application',
  },
};

/** How long the stage toast stays. */
const TOAST_MS = 5000;

/**
 * The list order the Applications page passed along (router state). The
 * browser keeps it in history, so it survives a refresh.
 */
function orderFromHistory(): number[] {
  const order = (history.state as { order?: unknown } | null)?.order;
  return Array.isArray(order) &&
    order.every((id: unknown) => typeof id === 'number')
    ? order
    : [];
}

/** "https://meilin.dev/" → "meilin.dev". */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/**
 * One applicant's full profile (WBS 4.4): contact details, cover note,
 * AI fit score, and their resume in an inline PDF viewer.
 */
@Component({
  selector: 'app-applicant-profile',
  host: { '[style.--stuck-bottom.px]': 'stuckBottom()' },
  imports: [
    DatePipe,
    ActivityLog,
    InterviewList,
    RecommendationCard,
    RouterLink,
    FitScoreCard,
    NotesAndRating,
    RatingAverageBadge,
    RejectReasonPicker,
    ResumeViewer,
    StageTrack,
  ],
  templateUrl: './applicant-profile.html',
  styleUrl: './applicant-profile.scss',
})
export class ApplicantProfile {
  private readonly title = inject(Title);
  private readonly destroyRef = inject(DestroyRef);
  private readonly applicationsApi = inject(ApplicationsService);
  private readonly screeningsApi = inject(AiScreeningsService);
  private readonly auth = inject(AuthService);

  /** From the route: /applications/:id */
  readonly id = input.required<string>();

  protected readonly KanbanStage = KanbanStage;
  protected readonly application = signal<ApplicationRow | null>(null);
  private readonly interviewList = viewChild(InterviewList);
  protected readonly isLoading = signal(true);
  /** Set for errors other than "not found"; offers a retry. */
  protected readonly loadError = signal<string | null>(null);
  /** Why the last Score / Re-score could not run. */
  protected readonly actionError = signal<string | null>(null);

  protected readonly initials = computed(() =>
    initials(this.application()?.full_name ?? ''),
  );

  /** True while a screening is in flight. */
  protected readonly isScoring = signal(false);

  /** Making an offer is the recruitment manager's call. */
  protected readonly canOffer = computed(() =>
    this.auth.hasRole(UserRole.MANAGER),
  );
  /** Hidden for recruiters when the next step would be Offer. */
  protected readonly nextAction = computed(() => {
    const stage = this.application()?.kanban_stage;
    const step = stage ? (NEXT_STEP[stage] ?? null) : null;
    return step?.stage === KanbanStage.OFFER && !this.canOffer() ? null : step;
  });
  /** Where the sticky header ends; the resume viewer sits just below it. */
  protected readonly stuckBottom = signal(0);
  private readonly stuck = viewChild<ElementRef<HTMLElement>>('stuck');

  /** A move that emails the applicant, waiting for the confirm dialog. */
  protected readonly pendingMove = signal<KanbanStage | null>(null);
  /** Why, while the reject confirm is open. */
  protected readonly rejectReason = signal<RejectReason | null>(null);
  /** What the confirm dialog says about the pending move. */
  protected readonly pendingConfirm = computed(() => {
    const row = this.application();
    const stage = this.pendingMove();
    return row && stage ? moveConfirm(row, stage) : null;
  });
  private readonly moveDialog =
    viewChild<ElementRef<HTMLDialogElement>>('moveDialog');
  /** Recruiters only open profiles on their own postings, so both can move. */
  protected readonly canMove = computed(
    () =>
      this.auth.hasRole(UserRole.MANAGER) ||
      this.auth.hasRole(UserRole.RECRUITER),
  );
  protected readonly isMoving = signal(false);
  protected readonly flash = signal<string | null>(null);
  protected readonly stageError = signal<string | null>(null);

  /** Applicant ids in the order of the list this page was opened from. */
  protected readonly order = signal<number[]>(orderFromHistory());
  protected readonly position = computed(() =>
    this.order().indexOf(Number(this.id())),
  );
  protected readonly previousId = computed(() => {
    const i = this.position();
    return i > 0 ? this.order()[i - 1] : null;
  });
  protected readonly nextId = computed(() => {
    const i = this.position();
    return i !== -1 && i < this.order().length - 1 ? this.order()[i + 1] : null;
  });

  protected readonly displayUrl = displayUrl;

  constructor() {
    // Load again whenever the route id changes (also after Next/Previous).
    effect(() => this.load(this.id()));
    // The header wraps onto more lines on narrow screens, so measure it.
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
    // Opened from a link, not the list: step through everyone, best fit first.
    if (!this.order().length) this.loadDefaultOrder();
    effect((onCleanup) => {
      if (!this.flash()) return;
      const timer = setTimeout(() => this.flash.set(null), TOAST_MS);
      onCleanup(() => clearTimeout(timer));
    });
    effect(() => {
      const name = this.isLoading()
        ? 'Applicant'
        : (this.application()?.full_name ?? 'Applicant not found');
      this.title.setTitle(`${name} · Applications · TalentFlow`);
    });
  }

  load(id = this.id()): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.application.set(null);
    this.applicationsApi
      .get(Number(id))
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (row: ApplicationRow) => this.application.set(row),
        error: (err: unknown) => {
          const isNotFound =
            err instanceof HttpErrorResponse &&
            err.status === HttpStatusCode.NotFound;
          // Not found shows the "Applicant not found" message instead.
          if (!isNotFound) {
            this.loadError.set(apiErrorMessage(err, LOAD_FAILED_MESSAGE));
          }
        },
      });
  }
  /** Moves that email the applicant ask first; the rest save right away. */
  protected askMove(stage: KanbanStage): void {
    const row = this.application();
    // Into Interview from earlier stages: pick the time while moving.
    if (
      row &&
      stage === KanbanStage.INTERVIEW &&
      (row.kanban_stage === KanbanStage.APPLIED ||
        row.kanban_stage === KanbanStage.SCREENING)
    ) {
      this.interviewList()?.openSchedule(true);
      return;
    }
    if (row && moveConfirm(row, stage)) {
      this.rejectReason.set(null);
      this.pendingMove.set(stage);
      this.moveDialog()?.nativeElement.showModal();
    } else {
      this.changeStage(stage);
    }
  }

  protected confirmMove(): void {
    const stage = this.pendingMove();
    const reason = this.rejectReason();
    this.cancelMove();
    if (stage) this.changeStage(stage, reason);
  }

  protected cancelMove(): void {
    this.moveDialog()?.nativeElement.close();
    this.pendingMove.set(null);
  }

  protected copyEmail(email: string): void {
    navigator.clipboard
      ?.writeText(email)
      .then(() => this.flash.set('Email copied.'))
      .catch(() => undefined);
  }

  /** Saves right away; goes back to the old stage if the API says no. */
  protected changeStage(
    stage: KanbanStage,
    reason: RejectReason | null = null,
  ): void {
    const row = this.application();
    if (!row || stage === row.kanban_stage || this.isMoving()) return;
    const previous = row.kanban_stage;
    this.patch({ kanban_stage: stage });
    this.isMoving.set(true);
    this.stageError.set(null);
    this.applicationsApi
      .updateStage(row.id, stage, reason)
      .pipe(
        finalize(() => this.isMoving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ kanban_stage }: StageUpdate) => {
          this.patch({ kanban_stage });
          this.flash.set(
            NOTIFIED_STAGES.includes(kanban_stage)
              ? `${row.full_name} will be emailed about the move to ${kanban_stage}.`
              : `Moved to ${kanban_stage}.`,
          );
        },
        error: (err: unknown) => {
          this.patch({ kanban_stage: previous });
          this.stageError.set(
            apiErrorMessage(
              err,
              `Could not move ${row.full_name} to ${stage}.`,
            ),
          );
        },
      });
  }

  /** A manager approved (Offer) or rejected from the recommendation card. */
  protected onRecommendationMoved(stage: KanbanStage): void {
    this.patch({ kanban_stage: stage });
  }

  /** Booked from the profile: the API already moved them to Interview. */
  protected onInterviewScheduled(result: ScheduleInterviewResponse): void {
    this.patch({ kanban_stage: result.kanban_stage });
  }

  private patch(changes: Partial<ApplicationRow>): void {
    const row = this.application();
    if (row) this.application.set({ ...row, ...changes });
    // Anything that changed the application may have added to its log.
    this.activityVersion.update((v: number) => v + 1);
  }

  /** Bumped after changes, so the Activity card reloads. */
  protected readonly activityVersion = signal(0);

  private loadDefaultOrder(): void {
    this.applicationsApi
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows: ApplicationRow[]) =>
          this.order.set(
            sortApplications(rows, [
              DEFAULT_QUERY.sort,
              DEFAULT_QUERY.thenBy,
            ]).map((row: ApplicationRow) => row.id),
          ),
        // Without the list, the page simply has no Previous / Next.
        error: () => undefined,
      });
  }

  /** Keeps the rating in the header in step with the Notes and rating card. */
  protected updateRating(rating: RatingAverage): void {
    const row = this.application();
    if (row) this.application.set({ ...row, rating });
  }

  protected updateNoteCount(note_count: number): void {
    const row = this.application();
    if (row) this.application.set({ ...row, note_count });
  }

  /** Score resume / Re-score / Retry. Each call uses Gemini quota. */
  protected score(): void {
    const row = this.application();
    if (!row || this.isScoring()) return;
    this.actionError.set(null);
    if (!row.resume) {
      this.actionError.set(NO_RESUME_MESSAGE);
      return;
    }
    this.isScoring.set(true);
    this.screeningsApi
      .screenOrRetry(row.id, row.screening !== null, !!row.screening_outdated)
      .pipe(
        finalize(() => this.isScoring.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (screening: AiScreening) =>
          this.application.set({
            ...row,
            screening,
            screening_outdated: false,
          }),
        error: (err: unknown) =>
          this.actionError.set(apiErrorMessage(err, SCORE_FAILED_MESSAGE)),
      });
  }
}
