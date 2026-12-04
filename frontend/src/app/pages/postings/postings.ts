import { DatePipe, ViewportScroller } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  concatMap,
  finalize,
  forkJoin,
  from,
  map,
  Observable,
  of,
  toArray,
} from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import {
  ApplicationRow,
  ApplicationsService,
  BulkMoveResult,
  BulkMoveService,
  KanbanStage,
} from '../../core/applications';
import { User, UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import {
  fullName,
  JobAssignment,
  JobAssignmentsService,
  JobAssignmentWithUser,
} from '../../core/job-assignments';
import {
  JobPosting,
  JobPostingResponse,
  JobPostingStatus,
  JobPostingsService,
  STATUS_LABELS,
  splitRequirements,
} from '../../core/job-postings';
import { UsersService } from '../../core/users';
import { Pager, pageOf } from '../../shared/pager';
import { AssignmentChanges, PostingAssignments } from './posting-assignments';

/** Status tabs above the list. Values match JobPostingStatus. */
enum PostingFilter {
  ALL = 'all',
  OPEN = 'open',
  CLOSED = 'closed',
}

/** One card, with what the template shows worked out once. */
type PostingCard = {
  posting: JobPosting;
  /** Every requirement, for the details popup. */
  requirements: string[];
  /** Edited on a later day than it was posted. */
  wasUpdated: boolean;
};

/** How long a success toast stays before it hides itself. */
const TOAST_MS = 5000;

/** Cards per page: three full rows of the 3-column grid. */
const PAGE_SIZE = 9;

const NO_ASSIGNMENTS: JobAssignmentWithUser[] = [];

/** Shown when the API gives no reason of its own. */
enum AssignmentError {
  ASSIGN = 'Could not update the recruiters.',
  REMOVE = 'Could not remove the recruiter.',
  LOAD_ASSIGNMENTS = 'Could not load recruiter assignments.',
  LOAD_RECRUITERS = 'Could not load the recruiters.',
}

/**
 * Lists every job posting for signed-in staff, with the recruiters assigned
 * to each (WBS 4.5.2.1). Managers can also create, edit, open or close, and
 * delete postings, and assign recruiters to them here.
 */
/** Stages that are still waiting on a decision when a posting closes. */
const STILL_OPEN_STAGES: readonly KanbanStage[] = [
  KanbanStage.APPLIED,
  KanbanStage.SCREENING,
  KanbanStage.INTERVIEW,
];
/** The bulk move endpoint takes at most this many at once. */
const BULK_CHUNK = 100;

@Component({
  selector: 'app-postings',
  imports: [
    DatePipe,
    Pager,
    ReactiveFormsModule,
    RouterLink,
    PostingAssignments,
  ],
  templateUrl: './postings.html',
  styleUrl: './postings.scss',
})
export class Postings implements OnInit {
  private readonly postingsApi = inject(JobPostingsService);
  private readonly assignmentsApi = inject(JobAssignmentsService);
  private readonly usersApi = inject(UsersService);
  private readonly applicationsApi = inject(ApplicationsService);
  private readonly bulkMove = inject(BulkMoveService);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scroller = inject(ViewportScroller);

  /** Set by the form after saving: highlights that posting. */
  readonly saved = input<string>();
  readonly action = input<'created' | 'updated'>();

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly status = JobPostingStatus;
  protected readonly canManage = computed(() =>
    this.auth.hasRole(UserRole.MANAGER),
  );
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly postings = signal<JobPosting[]>([]);
  protected readonly filter = signal<PostingFilter>(PostingFilter.ALL);
  protected readonly searchControl = new FormControl('', {
    nonNullable: true,
  });
  protected readonly pendingIds = signal<ReadonlySet<number>>(new Set());
  protected readonly confirming = signal<JobPosting | null>(null);
  /**
   * Applicants still waiting on the posting being closed (Applied,
   * Screening, Interview); null while loading. They can be rejected with
   * "Position filled" in the same step, so nobody waits forever.
   */
  protected readonly stillOpen = signal<number[] | null>(null);
  protected readonly rejectStillOpen = signal(false);
  protected readonly deleting = signal<JobPosting | null>(null);
  protected readonly flash = signal<string | null>(null);
  private readonly highlightId = signal<number | null>(null);
  private readonly query = toSignal(this.searchControl.valueChanges, {
    initialValue: '',
  });

  protected readonly assignments = signal<JobAssignmentWithUser[]>([]);
  /** Recruiters a manager can assign; recruiters can't list accounts. */
  protected readonly recruiters = signal<User[]>([]);
  protected readonly currentUserId = computed(
    () => this.auth.user()?.id ?? null,
  );

  private readonly assignmentsByPosting = computed(() => {
    const byPosting = new Map<number, JobAssignmentWithUser[]>();
    for (const a of this.assignments()) {
      byPosting.set(a.job_posting_id, [
        ...(byPosting.get(a.job_posting_id) ?? []),
        a,
      ]);
    }
    return byPosting;
  });

  private readonly dialog =
    viewChild<ElementRef<HTMLDialogElement>>('confirmDialog');
  private readonly deleteDialog =
    viewChild<ElementRef<HTMLDialogElement>>('deleteDialog');
  private readonly detailsDialog =
    viewChild<ElementRef<HTMLDialogElement>>('detailsDialog');

  /** The card whose full details are open in the popup. */
  protected readonly viewing = signal<PostingCard | null>(null);

  protected readonly counts = computed(() => {
    const all = this.postings();
    const countOf = (status: JobPostingStatus) =>
      all.filter((p: JobPosting) => p.status === status).length;
    return {
      [PostingFilter.ALL]: all.length,
      [PostingFilter.OPEN]: countOf(JobPostingStatus.OPEN),
      [PostingFilter.CLOSED]: countOf(JobPostingStatus.CLOSED),
    };
  });

  protected readonly pageSize = PAGE_SIZE;
  /** Back to the first page whenever the filter or search changes. */
  protected readonly page = linkedSignal({
    source: () => [this.filter(), this.query()],
    computation: () => 1,
  });

  protected readonly visible = computed(() => {
    const filter = this.filter();
    const q = this.query().trim().toLowerCase();
    return this.postings().filter(
      (p: JobPosting) =>
        (filter === PostingFilter.ALL || p.status === filter.valueOf()) &&
        (!q ||
          [p.title, p.department, p.location].some((text: string) =>
            text.toLowerCase().includes(q),
          )),
    );
  });

  protected readonly cards = computed(() =>
    pageOf(this.visible(), this.page(), PAGE_SIZE).map(
      (posting: JobPosting): PostingCard => ({
        posting,
        requirements: splitRequirements(posting.requirements),
        wasUpdated: !isSameDay(posting.created_at, posting.updated_at),
      }),
    ),
  );

  protected readonly filters: { key: PostingFilter; label: string }[] = [
    { key: PostingFilter.ALL, label: 'All' },
    { key: PostingFilter.OPEN, label: 'Open' },
    { key: PostingFilter.CLOSED, label: 'Closed' },
  ];

  constructor() {
    // Success toasts hide on their own; errors stay until dismissed.
    effect((onCleanup) => {
      if (!this.flash()) return;
      const timer = setTimeout(() => this.flash.set(null), TOAST_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  ngOnInit(): void {
    const savedId = Number(this.saved());
    if (savedId) {
      this.highlightId.set(savedId);
      this.flash.set(
        this.action() === 'updated' ? 'Changes saved.' : 'Job posting created.',
      );
      // Drop ?saved=… so a refresh doesn't show the message again.
      void this.router.navigate([], { queryParams: {}, replaceUrl: true });
    }
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.postingsApi
      .list()
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list: JobPosting[]) => this.postings.set(list),
        error: (err: unknown) =>
          this.loadError.set(
            apiErrorMessage(err, 'Could not load job postings.'),
          ),
      });
    this.loadAssignments();
  }

  protected assignmentsFor(posting: JobPosting): JobAssignmentWithUser[] {
    return this.assignmentsByPosting().get(posting.id) ?? NO_ASSIGNMENTS;
  }

  /** Saves the ticks from the Assign dialog: adds and removals together. */
  protected saveAssignments(
    posting: JobPosting,
    { add, remove }: AssignmentChanges,
  ): void {
    const byId = new Map(this.recruiters().map((r: User) => [r.id, r]));
    const added = add.filter((id: number) => byId.has(id));
    const all = <T>(calls: Observable<T>[]): Observable<T[]> =>
      calls.length ? forkJoin(calls) : of([]);

    this.startAction(posting);
    forkJoin({
      created: all(
        added.map((id: number) => this.assignmentsApi.assign(posting.id, id)),
      ),
      removed: all(
        remove.map((a: JobAssignmentWithUser) =>
          this.assignmentsApi.remove(a.id),
        ),
      ),
    })
      .pipe(
        finalize(() => this.endAction(posting)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ created }: { created: JobAssignment[] }) => {
          const gone = new Set(remove.map((a: JobAssignmentWithUser) => a.id));
          this.assignments.update((list: JobAssignmentWithUser[]) => [
            ...list.filter((a: JobAssignmentWithUser) => !gone.has(a.id)),
            ...created.map((a: JobAssignment): JobAssignmentWithUser => ({
              ...a,
              user: byId.get(a.user_id) as User,
            })),
          ]);
          this.flash.set(
            assignmentMessage(
              posting.title,
              added.map((id: number) => fullName(byId.get(id) as User)),
              remove.map((a: JobAssignmentWithUser) => fullName(a.user)),
            ),
          );
        },
        error: (err: unknown) => {
          this.actionError.set(apiErrorMessage(err, AssignmentError.ASSIGN));
          // Some calls may have gone through; show what was actually saved.
          this.reloadAssignments();
        },
      });
  }

  protected unassign(
    posting: JobPosting,
    assignment: JobAssignmentWithUser,
  ): void {
    this.startAction(posting);
    this.assignmentsApi
      .remove(assignment.id)
      .pipe(
        finalize(() => this.endAction(posting)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.assignments.update((list: JobAssignmentWithUser[]) =>
            list.filter((a: JobAssignmentWithUser) => a.id !== assignment.id),
          );
          this.flash.set(
            `${fullName(assignment.user)} was removed from ` +
              `“${posting.title}”.`,
          );
        },
        error: (err: unknown) =>
          this.actionError.set(apiErrorMessage(err, AssignmentError.REMOVE)),
      });
  }

  /** Assignments for every staff member; recruiters to pick for managers. */
  private loadAssignments(): void {
    this.reloadAssignments();
    if (!this.canManage()) return;
    this.usersApi
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list: User[]) =>
          this.recruiters.set(
            list.filter(
              (u: User) =>
                u.role === UserRole.RECRUITER && u.is_active !== false,
            ),
          ),
        error: (err: unknown) =>
          this.actionError.set(
            apiErrorMessage(err, AssignmentError.LOAD_RECRUITERS),
          ),
      });
  }

  private reloadAssignments(): void {
    this.assignmentsApi
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list: JobAssignmentWithUser[]) => this.assignments.set(list),
        error: (err: unknown) =>
          this.actionError.set(
            apiErrorMessage(err, AssignmentError.LOAD_ASSIGNMENTS),
          ),
      });
  }

  /** Shows the new page from the top, under the sticky header. */
  protected goToPage(page: number): void {
    this.page.set(page);
    this.scroller.scrollToPosition([0, 0]);
  }

  protected clearFilters(): void {
    this.filter.set(PostingFilter.ALL);
    this.searchControl.setValue('');
  }

  protected isHighlighted(posting: JobPosting): boolean {
    return this.highlightId() === posting.id;
  }

  /** Cards stay short; the description and requirements open here. */
  protected openDetails(card: PostingCard): void {
    this.viewing.set(card);
    this.detailsDialog()?.nativeElement.showModal();
  }

  protected closeDetails(): void {
    this.detailsDialog()?.nativeElement.close();
    this.viewing.set(null);
  }

  /** Closing asks first because it stops intake; reopening is immediate. */
  protected toggle(posting: JobPosting): void {
    if (posting.status === JobPostingStatus.OPEN) {
      this.confirming.set(posting);
      this.rejectStillOpen.set(false);
      this.loadStillOpen(posting);
      this.dialog()?.nativeElement.showModal();
    } else {
      this.setStatus(posting, JobPostingStatus.OPEN);
    }
  }

  protected confirmClose(): void {
    const posting = this.confirming();
    const toReject = this.rejectStillOpen() ? (this.stillOpen() ?? []) : [];
    this.cancelClose();
    if (posting) this.setStatus(posting, JobPostingStatus.CLOSED, toReject);
  }

  private loadStillOpen(posting: JobPosting): void {
    this.stillOpen.set((posting.applicant_count ?? 0) > 0 ? null : []);
    if (this.stillOpen()) return;
    this.applicationsApi
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows: ApplicationRow[]) =>
          this.stillOpen.set(
            rows
              .filter(
                (r) =>
                  r.job_posting_id === posting.id &&
                  STILL_OPEN_STAGES.includes(r.kanban_stage),
              )
              .map((r) => r.id),
          ),
        // Closing still works; it just can't offer to reject them.
        error: () => this.stillOpen.set([]),
      });
  }

  /** Rejects with "Position filled" (and emails), 100 at a time. */
  private rejectAsFilled(ids: number[]): Observable<number> {
    const chunks: number[][] = [];
    for (let i = 0; i < ids.length; i += BULK_CHUNK) {
      chunks.push(ids.slice(i, i + BULK_CHUNK));
    }
    return from(chunks).pipe(
      concatMap((chunk) =>
        this.bulkMove.move(chunk, KanbanStage.REJECTED, 'Position filled'),
      ),
      toArray(),
      map((all: BulkMoveResult[][]) => all.flat().filter((r) => r.ok).length),
    );
  }

  protected cancelClose(): void {
    this.dialog()?.nativeElement.close();
    this.confirming.set(null);
  }

  /** Applications keep their posting, so those can only be closed. */
  protected hasApplicants(posting: JobPosting): boolean {
    return (posting.applicant_count ?? 0) > 0;
  }

  /** Deleting can't be undone, so it always asks first. */
  protected askDelete(posting: JobPosting): void {
    if (this.hasApplicants(posting)) return;
    this.deleting.set(posting);
    this.deleteDialog()?.nativeElement.showModal();
  }

  protected cancelDelete(): void {
    this.deleteDialog()?.nativeElement.close();
    this.deleting.set(null);
  }

  /** The API refuses (409) when the posting has applicants. */
  protected confirmDelete(): void {
    const posting = this.deleting();
    this.cancelDelete();
    if (!posting) return;
    this.startAction(posting);
    this.postingsApi
      .remove(posting.id)
      .pipe(
        finalize(() => this.endAction(posting)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.postings.update((list: JobPosting[]) =>
            list.filter((p: JobPosting) => p.id !== posting.id),
          );
          this.flash.set(`“${posting.title}” was deleted.`);
        },
        error: (err: unknown) =>
          this.actionError.set(
            apiErrorMessage(err, 'Could not delete the posting.'),
          ),
      });
  }

  private startAction(posting: JobPosting): void {
    this.actionError.set(null);
    this.flash.set(null);
    this.pendingIds.update((ids: ReadonlySet<number>) =>
      new Set(ids).add(posting.id),
    );
  }

  private endAction(posting: JobPosting): void {
    this.pendingIds.update((ids: ReadonlySet<number>) => {
      const next = new Set(ids);
      next.delete(posting.id);
      return next;
    });
  }

  private setStatus(
    posting: JobPosting,
    status: JobPostingStatus,
    toReject: number[] = [],
  ): void {
    this.startAction(posting);
    let rejected = 0;
    this.postingsApi
      .setStatus(posting.id, status)
      .pipe(
        concatMap((res: JobPostingResponse) =>
          toReject.length
            ? this.rejectAsFilled(toReject).pipe(
                map((n: number) => {
                  rejected = n;
                  return res;
                }),
              )
            : of(res),
        ),
        finalize(() => this.endAction(posting)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ job_posting }: JobPostingResponse) => {
          this.postings.update((list: JobPosting[]) =>
            list.map((p: JobPosting) =>
              p.id === posting.id
                ? { ...p, ...job_posting, author: p.author }
                : p,
            ),
          );
          this.flash.set(
            this.statusMessage(posting.title, status) +
              (rejected
                ? ` ${rejected} ${rejected === 1 ? 'applicant was' : 'applicants were'} told the position is filled.`
                : ''),
          );
        },
        error: (err: unknown) =>
          this.actionError.set(
            apiErrorMessage(err, 'Could not update the posting.'),
          ),
      });
  }

  private statusMessage(title: string, status: JobPostingStatus): string {
    return status === JobPostingStatus.OPEN
      ? `“${title}” is open and back on the careers page.`
      : `“${title}” is closed and no longer accepts applications.`;
  }
}

/** "Ana Lim", "Ana Lim and Rey Cruz", "Ana Lim, Rey Cruz and Jo Tan". */
function listNames(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** The flash after saving the Assign dialog. */
function assignmentMessage(
  title: string,
  added: string[],
  removed: string[],
): string {
  const verb = (names: string[]) => (names.length === 1 ? 'was' : 'were');
  if (added.length && removed.length) {
    return `Recruiters for “${title}” were updated.`;
  }
  if (added.length) {
    return `${listNames(added)} ${verb(added)} assigned to “${title}”.`;
  }
  return `${listNames(removed)} ${verb(removed)} removed from “${title}”.`;
}

/** True when both ISO times fall on the same calendar day here. */
function isSameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}
