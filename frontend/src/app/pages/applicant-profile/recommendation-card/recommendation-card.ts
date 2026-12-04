import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { finalize, Observable } from 'rxjs';
import { apiErrorMessage } from '../../../core/api/api-error';
import {
  KanbanStage,
  NotApprovedNext,
  OfferRecommendation,
  OfferRecommendationsService,
  RECOMMENDATION_NOTE_MAX,
  RECOMMENDATION_NOTE_MIN,
  RecommendationStatus,
  staffName,
} from '../../../core/applications';
import { UserRole } from '../../../core/auth/auth.models';
import { AuthService } from '../../../core/auth/auth.service';

/** Which dialog is open. */
type Dialog = 'recommend' | 'approve' | 'decline';

/**
 * Offer recommendation on the applicant profile. Recruiters recommend an
 * applicant at Interview (with a reason); managers approve, which sends the
 * offer, or don't. The applicant isn't told until a manager approves.
 */
@Component({
  selector: 'app-recommendation-card',
  imports: [DatePipe, ReactiveFormsModule],
  templateUrl: './recommendation-card.html',
  styleUrl: './recommendation-card.scss',
})
export class RecommendationCard {
  private readonly api = inject(OfferRecommendationsService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogEl =
    viewChild<ElementRef<HTMLDialogElement>>('recDialog');

  readonly applicationId = input.required<number>();
  readonly applicantName = input.required<string>();
  readonly postingTitle = input.required<string>();
  readonly stage = input.required<KanbanStage>();
  /** Approving or rejecting moved the applicant; the page shows the new stage. */
  readonly stageChanged = output<KanbanStage>();

  protected readonly Status = RecommendationStatus;
  protected readonly Next = NotApprovedNext;
  protected readonly staffName = staffName;
  protected readonly noteMin = RECOMMENDATION_NOTE_MIN;
  protected readonly noteMax = RECOMMENDATION_NOTE_MAX;

  protected readonly isManager = computed(() =>
    this.auth.hasRole(UserRole.MANAGER),
  );
  protected readonly isRecruiter = computed(() =>
    this.auth.hasRole(UserRole.RECRUITER),
  );

  protected readonly rec = signal<OfferRecommendation | null>(null);
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly dialog = signal<Dialog | null>(null);
  protected readonly isSaving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly isConfirmingWithdraw = signal(false);

  protected readonly noteControl = new FormControl('', { nonNullable: true });
  protected readonly reasonControl = new FormControl('', { nonNullable: true });
  protected readonly nextControl = new FormControl<NotApprovedNext>(
    NotApprovedNext.INTERVIEW,
    { nonNullable: true },
  );
  private readonly noteText = toSignal(this.noteControl.valueChanges, {
    initialValue: '',
  });
  private readonly nextValue = toSignal(this.nextControl.valueChanges, {
    initialValue: NotApprovedNext.INTERVIEW,
  });
  protected readonly noteLength = computed(() => this.noteText().trim().length);
  protected readonly isRejecting = computed(
    () => this.nextValue() === NotApprovedNext.REJECTED,
  );

  protected readonly pending = computed(() => {
    const r = this.rec();
    return r?.status === RecommendationStatus.PENDING ? r : null;
  });
  /** Recruiters recommend; only once the applicant is at Interview. */
  protected readonly canRecommend = computed(
    () =>
      this.isRecruiter() &&
      this.stage() === KanbanStage.INTERVIEW &&
      !this.pending(),
  );
  protected readonly isMine = computed(
    () =>
      !!this.pending() &&
      this.pending()?.recommended_by?.id === this.auth.user()?.id,
  );
  /** Only shown when there's something to say or do. */
  protected readonly isVisible = computed(
    () =>
      this.canRecommend() ||
      !!this.rec() ||
      (this.isRecruiter() && this.stage() === KanbanStage.INTERVIEW),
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
      .get(id)
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (r: OfferRecommendation | null) => this.rec.set(r),
        error: (err: unknown) =>
          this.loadError.set(
            apiErrorMessage(err, 'Could not load the offer recommendation.'),
          ),
      });
  }

  protected open(which: Dialog): void {
    this.error.set(null);
    this.noteControl.setValue('');
    this.reasonControl.setValue('');
    this.nextControl.setValue(NotApprovedNext.INTERVIEW);
    this.dialog.set(which);
    this.dialogEl()?.nativeElement.showModal();
  }

  /** Esc or Cancel; not while saving. */
  protected close(event?: Event): void {
    if (this.isSaving()) {
      event?.preventDefault();
      return;
    }
    this.dialogEl()?.nativeElement.close();
    this.dialog.set(null);
  }

  protected submit(): void {
    const which = this.dialog();
    if (!which || this.isSaving()) return;
    const id = this.applicationId();
    const name = this.applicantName();
    let request: Observable<OfferRecommendation>;
    let done: string;
    let movedTo: KanbanStage | null = null;
    if (which === 'recommend') {
      const note = this.noteControl.value.trim();
      if (note.length < RECOMMENDATION_NOTE_MIN) {
        this.error.set(
          `Say why in at least ${RECOMMENDATION_NOTE_MIN} characters.`,
        );
        return;
      }
      request = this.api.recommend(id, note);
      done = `Recommendation sent. The managers will be emailed; ${name} won't be told yet.`;
    } else if (which === 'approve') {
      request = this.api.approve(id);
      done = `Offer approved. ${name} will be emailed the offer.`;
      movedTo = KanbanStage.OFFER;
    } else {
      const next = this.nextControl.value;
      request = this.api.decline(id, this.reasonControl.value.trim(), next);
      if (next === NotApprovedNext.REJECTED) {
        movedTo = KanbanStage.REJECTED;
        done = `Not approved. ${name} was moved to Rejected and will be emailed.`;
      } else {
        done = `Not approved. ${name} stays at Interview and wasn't told.`;
      }
    }
    this.isSaving.set(true);
    this.error.set(null);
    request
      .pipe(
        finalize(() => this.isSaving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (r: OfferRecommendation) => {
          this.rec.set(r);
          this.dialogEl()?.nativeElement.close();
          this.dialog.set(null);
          this.notice.set(done);
          if (movedTo) this.stageChanged.emit(movedTo);
        },
        // What was typed stays, so nothing is lost on retry.
        error: (err: unknown) => {
          this.error.set(apiErrorMessage(err, 'Could not save. Try again.'));
          this.load();
        },
      });
  }

  protected withdraw(): void {
    if (this.isSaving()) return;
    this.isSaving.set(true);
    this.error.set(null);
    this.api
      .withdraw(this.applicationId())
      .pipe(
        finalize(() => {
          this.isSaving.set(false);
          this.isConfirmingWithdraw.set(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (r: OfferRecommendation) => {
          this.rec.set(r);
          this.notice.set('Recommendation withdrawn.');
        },
        error: (err: unknown) => {
          this.error.set(apiErrorMessage(err, 'Could not withdraw it.'));
          this.load();
        },
      });
  }
}
