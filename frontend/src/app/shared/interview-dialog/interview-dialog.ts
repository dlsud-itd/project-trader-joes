import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { finalize, Observable } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import {
  fromInterviewIso,
  Interview,
  INTERVIEW_LENGTHS,
  INTERVIEW_NOTES_MAX,
  InterviewInput,
  InterviewMode,
  InterviewsService,
  ScheduleInterviewResponse,
  todayInManila,
  toInterviewIso,
} from '../../core/interviews';

/** A link someone can click: http(s) and a host. */
const MEETING_URL = /^https?:\/\/[^\s/$.?#][^\s]*\.[^\s]+$/i;

/** In person needs an address; online needs a link. Times are in the future. */
function interviewValid(group: AbstractControl): ValidationErrors | null {
  const v = group.getRawValue() as {
    date: string;
    time: string;
    mode: InterviewMode;
    location: string;
    meeting_url: string;
  };
  const errors: ValidationErrors = {};
  if (v.date && v.time) {
    const at = Date.parse(toInterviewIso(v.date, v.time));
    if (!(at > Date.now())) errors['past'] = true;
  }
  if (v.mode === InterviewMode.IN_PERSON && !v.location.trim()) {
    errors['location'] = true;
  }
  if (
    v.mode === InterviewMode.ONLINE &&
    !MEETING_URL.test(v.meeting_url.trim())
  ) {
    errors['meetingUrl'] = true;
  }
  return Object.keys(errors).length ? errors : null;
}

/**
 * Schedule or reschedule an interview, in a modal. Saves through the API
 * itself and tells the page what came back. Times are in PH time.
 */
@Component({
  selector: 'app-interview-dialog',
  imports: [ReactiveFormsModule],
  templateUrl: './interview-dialog.html',
  styleUrl: './interview-dialog.scss',
})
export class InterviewDialog {
  private readonly api = inject(InterviewsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  readonly applicationId = input.required<number>();
  readonly applicantName = input.required<string>();
  /** Offer "Move without a time", when opened for a stage move. */
  readonly canSkip = input(false);
  /** Shown by the title when scheduling several in a row, e.g. "1 of 3". */
  readonly step = input<string | null>(null);
  readonly skipLabel = input('Move without a time');
  readonly cancelLabel = input('Cancel');

  /** A new interview was booked; the applicant is now at Interview. */
  readonly scheduled = output<ScheduleInterviewResponse>();
  /** An existing interview was changed. */
  readonly updated = output<Interview>();
  /** Move to Interview now and send the time later. */
  readonly skipped = output<void>();
  readonly closed = output<void>();

  protected readonly InterviewMode = InterviewMode;
  protected readonly lengths = INTERVIEW_LENGTHS;
  protected readonly notesMax = INTERVIEW_NOTES_MAX;
  protected readonly minDate = signal(todayInManila());

  /** The interview being rescheduled; null when booking a new one. */
  protected readonly editing = signal<Interview | null>(null);
  protected readonly isSaving = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The API's "you already have an interview then" note, with Book anyway. */
  protected readonly overlap = signal<string | null>(null);
  protected readonly isSubmitted = signal(false);

  protected readonly form = inject(FormBuilder).nonNullable.group(
    {
      date: ['', Validators.required],
      time: ['', Validators.required],
      duration_minutes: [60],
      mode: [InterviewMode.ONLINE],
      location: [''],
      meeting_url: [''],
      notes: ['', Validators.maxLength(INTERVIEW_NOTES_MAX)],
    },
    { validators: [interviewValid] },
  );
  private readonly mode = toSignal(this.form.controls.mode.valueChanges, {
    initialValue: InterviewMode.ONLINE,
  });
  protected readonly isOnline = computed(
    () => this.mode() === InterviewMode.ONLINE,
  );

  /** Opens for a new interview, or to reschedule `interview`. */
  open(interview: Interview | null = null): void {
    this.editing.set(interview);
    this.error.set(null);
    this.overlap.set(null);
    this.isSubmitted.set(false);
    this.minDate.set(todayInManila());
    if (interview) {
      const { date, time } = fromInterviewIso(interview.scheduled_at);
      this.form.reset({
        date,
        time,
        duration_minutes: interview.duration_minutes,
        mode: interview.mode,
        location: interview.location ?? '',
        meeting_url: interview.meeting_url ?? '',
        notes: interview.notes ?? '',
      });
    } else {
      this.form.reset();
    }
    this.dialog()?.nativeElement.showModal();
  }

  /** Esc or Cancel; not while saving. */
  protected close(event?: Event): void {
    if (this.isSaving()) {
      event?.preventDefault();
      return;
    }
    this.dialog()?.nativeElement.close();
    this.closed.emit();
  }

  protected skip(): void {
    if (this.isSaving()) return;
    this.dialog()?.nativeElement.close();
    this.skipped.emit();
  }

  protected showError(name: string): boolean {
    return this.isSubmitted() && this.form.hasError(name);
  }

  protected fieldMissing(name: 'date' | 'time'): boolean {
    return this.isSubmitted() && this.form.controls[name].invalid;
  }

  /** `allowOverlap` after "Book anyway" on an overlap warning. */
  protected save(allowOverlap = false): void {
    this.isSubmitted.set(true);
    if (this.form.invalid || this.isSaving()) return;
    const v = this.form.getRawValue();
    const isOnline = v.mode === InterviewMode.ONLINE;
    const body: InterviewInput = {
      scheduled_at: toInterviewIso(v.date, v.time),
      duration_minutes: Number(v.duration_minutes),
      mode: v.mode,
      location: isOnline ? null : v.location.trim(),
      meeting_url: isOnline ? v.meeting_url.trim() : null,
      notes: v.notes.trim() || null,
      ...(allowOverlap && { allow_overlap: true }),
    };
    const editing = this.editing();
    const request: Observable<ScheduleInterviewResponse | Interview> = editing
      ? this.api.update(this.applicationId(), editing.id, body)
      : this.api.schedule(this.applicationId(), body);

    this.isSaving.set(true);
    this.error.set(null);
    this.overlap.set(null);
    request
      .pipe(
        finalize(() => this.isSaving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result: ScheduleInterviewResponse | Interview) => {
          this.dialog()?.nativeElement.close();
          if (editing) this.updated.emit(result as Interview);
          else this.scheduled.emit(result as ScheduleInterviewResponse);
        },
        // What was typed stays, so nothing is lost on retry.
        error: (err: unknown) => {
          if (
            err instanceof HttpErrorResponse &&
            err.status === HttpStatusCode.Conflict &&
            err.error?.overlap
          ) {
            this.overlap.set(
              apiErrorMessage(err, 'This overlaps another interview.'),
            );
            return;
          }
          this.error.set(
            apiErrorMessage(
              err,
              'Could not save the interview. Check your connection and try again.',
            ),
          );
        },
      });
  }
}
