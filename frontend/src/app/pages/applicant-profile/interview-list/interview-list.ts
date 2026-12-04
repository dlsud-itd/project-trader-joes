import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../../core/api/api-error';
import { KanbanStage } from '../../../core/applications';
import {
  Interview,
  INTERVIEW_MODE_LABELS,
  interviewWhen,
  InterviewsService,
  ScheduleInterviewResponse,
} from '../../../core/interviews';
import { InterviewDialog } from '../../../shared/interview-dialog';

/** Stages an interview can be booked from (same rule as the API). */
const SCHEDULABLE: readonly KanbanStage[] = [
  KanbanStage.APPLIED,
  KanbanStage.SCREENING,
  KanbanStage.INTERVIEW,
];

/** A past interview still counts as upcoming for an hour after it starts. */
const GRACE_MS = 60 * 60 * 1000;

/**
 * The applicant's interviews on their profile: upcoming first, then past
 * and cancelled ones. Staff schedule, reschedule, and cancel here; each
 * change emails the applicant.
 */
@Component({
  selector: 'app-interview-list',
  imports: [InterviewDialog],
  templateUrl: './interview-list.html',
  styleUrl: './interview-list.scss',
})
export class InterviewList {
  private readonly api = inject(InterviewsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = viewChild(InterviewDialog);

  readonly applicationId = input.required<number>();
  readonly applicantName = input.required<string>();
  readonly stage = input.required<KanbanStage>();
  readonly canEdit = input(false);

  /** Booked from here; the API moved the applicant to Interview. */
  readonly scheduled = output<ScheduleInterviewResponse>();
  /** "Move without a time" from a stage move. */
  readonly skipped = output<void>();

  protected readonly when = interviewWhen;
  protected readonly modeLabels = INTERVIEW_MODE_LABELS;

  protected readonly interviews = signal<Interview[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  /** The interview whose Cancel is waiting for a yes. */
  protected readonly confirmingCancel = signal<number | null>(null);
  protected readonly cancelling = signal<number | null>(null);
  /** True while the dialog was opened from a stage move. */
  protected readonly isForMove = signal(false);

  protected readonly upcoming = computed(() =>
    this.interviews().filter((i: Interview) => isUpcoming(i)),
  );
  protected readonly earlier = computed(() =>
    this.interviews()
      .filter((i: Interview) => !isUpcoming(i))
      .reverse(),
  );
  protected readonly canSchedule = computed(
    () => this.canEdit() && SCHEDULABLE.includes(this.stage()),
  );

  constructor() {
    effect(() => {
      const id = this.applicationId();
      untracked(() => this.load(id));
    });
  }

  load(id = this.applicationId()): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.api
      .list(id)
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list: Interview[]) => this.interviews.set(list),
        error: (err: unknown) =>
          this.loadError.set(
            apiErrorMessage(err, 'Could not load interviews.'),
          ),
      });
  }

  /** Opens the scheduler; `forMove` offers "Move without a time". */
  openSchedule(forMove = false): void {
    this.isForMove.set(forMove);
    this.dialog()?.open();
  }

  protected reschedule(interview: Interview): void {
    this.isForMove.set(false);
    this.dialog()?.open(interview);
  }

  protected onScheduled(result: ScheduleInterviewResponse): void {
    this.interviews.update((list: Interview[]) =>
      [...list, result.interview].sort(byTime),
    );
    this.notice.set(
      `Interview scheduled. ${this.applicantName()} will be emailed the details.`,
    );
    this.scheduled.emit(result);
  }

  protected onUpdated(updated: Interview): void {
    this.interviews.update((list: Interview[]) =>
      list
        .map((i: Interview) => (i.id === updated.id ? updated : i))
        .sort(byTime),
    );
    this.notice.set(
      `Interview updated. ${this.applicantName()} will be emailed if the time or place changed.`,
    );
  }

  protected cancel(interview: Interview): void {
    if (this.cancelling() !== null) return;
    this.cancelling.set(interview.id);
    this.error.set(null);
    this.api
      .cancel(this.applicationId(), interview.id)
      .pipe(
        finalize(() => {
          this.cancelling.set(null);
          this.confirmingCancel.set(null);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (cancelled: Interview) => {
          this.interviews.update((list: Interview[]) =>
            list.map((i: Interview) => (i.id === cancelled.id ? cancelled : i)),
          );
          this.notice.set(
            `Interview cancelled. ${this.applicantName()} will be emailed.`,
          );
        },
        error: (err: unknown) =>
          this.error.set(
            apiErrorMessage(err, 'Could not cancel the interview.'),
          ),
      });
  }
}

function isUpcoming(i: Interview, now = Date.now()): boolean {
  return !i.cancelled_at && Date.parse(i.scheduled_at) > now - GRACE_MS;
}

function byTime(a: Interview, b: Interview): number {
  return Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at);
}
