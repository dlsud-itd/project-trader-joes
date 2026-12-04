import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { finalize, Observable, switchMap, tap } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { User, UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import {
  ApplicationInput,
  ApplicationLimit,
  ApplicationResponse,
  CareersService,
  PHONE_PATTERN,
  PublicJobPosting,
  ResumeResponse,
  URL_PATTERN,
} from '../../core/careers';
import { HasUnsavedChanges, JobPostingStatus } from '../../core/job-postings';
import { ResumeInput } from '../../shared/resume-input';
import { ToastService } from '../../shared/toast/toast';

/** Where the applicant is in sending their application. */
enum ApplyStep {
  /** Filling in details. */
  FORM = 'form',
  /** POST /api/applications */
  SENDING = 'sending',
  /** POST /api/resumes */
  UPLOADING = 'uploading',
  /** The application is saved; only the resume needs to be sent again. */
  UPLOAD_FAILED = 'upload-failed',
  /** Both saved. */
  DONE = 'done',
}

type SavedApplication = { applicationId: number };

/** Public apply form: candidate details and resume for one open posting. */
@Component({
  selector: 'app-apply',
  imports: [ReactiveFormsModule, RouterLink, ResumeInput],
  templateUrl: './apply.html',
  styleUrl: './apply.scss',
  host: { '(window:beforeunload)': 'warnBeforeUnload($event)' },
})
export class Apply implements OnInit, HasUnsavedChanges {
  private readonly careers = inject(CareersService);
  private readonly title = inject(Title);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly privacyBox =
    viewChild<ElementRef<HTMLInputElement>>('privacyBox');
  /** From the route: /careers/:id/apply */
  readonly id = input.required<string>();
  /** ?from=applications, passed on so Back to the role keeps the way back. */
  readonly from = input<string>();
  protected readonly fromParams = computed(() => ({
    from: this.from() || null,
  }));

  protected readonly limit = ApplicationLimit;
  protected readonly applyStep = ApplyStep;
  protected readonly appPath = AppPath;

  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly isUnavailable = signal(false);
  protected readonly posting = signal<PublicJobPosting | null>(null);
  protected readonly resume = signal<File | null>(null);
  protected readonly step = signal<ApplyStep>(ApplyStep.FORM);
  protected readonly error = signal<string | null>(null);
  protected readonly hasSubmitted = signal(false);
  protected readonly isBusy = computed(
    () =>
      this.step() === ApplyStep.SENDING || this.step() === ApplyStep.UPLOADING,
  );
  protected readonly sentTo = signal('');
  /** Name and email came from the signed-in account. */
  protected readonly isFilled = signal(false);
  /**
   * A signed-in applicant who hasn't clicked the link in their confirmation
   * email yet. The API won't take the application until they have.
   */
  protected readonly needsConfirmation = computed(() => {
    const user = this.auth.user();
    return user?.role === UserRole.APPLICANT && !user.email_verified_at;
  });
  protected readonly confirmNote = signal<string | null>(null);
  protected readonly isResending = signal(false);

  /** Kept after the application is saved, so a failed upload can be retried. */
  private saved: SavedApplication | null = null;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    full_name: [
      '',
      {
        validators: [
          Validators.required,
          Validators.minLength(ApplicationLimit.FULL_NAME_MIN),
          Validators.maxLength(ApplicationLimit.FULL_NAME_MAX),
        ],
      },
    ],
    email: [
      '',
      {
        validators: [
          Validators.required,
          Validators.email,
          Validators.maxLength(ApplicationLimit.EMAIL_MAX),
        ],
      },
    ],
    phone: ['', { validators: [Validators.pattern(PHONE_PATTERN)] }],
    portfolio_url: [
      '',
      {
        validators: [
          Validators.pattern(URL_PATTERN),
          Validators.maxLength(ApplicationLimit.PORTFOLIO_URL_MAX),
        ],
      },
    ],
    cover_note: [
      '',
      { validators: [Validators.maxLength(ApplicationLimit.COVER_NOTE_MAX)] },
    ],
    accepted_privacy: [false, Validators.requiredTrue],
  });
  /** Live form state, for the checklist beside Submit. */
  private readonly formValue = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  /** What's still needed before sending, shown beside Submit. */
  protected readonly checklist = computed(() => {
    this.formValue();
    const { full_name, email } = this.form.controls;
    return [
      { label: 'Name', done: full_name.valid },
      { label: 'Email', done: email.valid || email.disabled },
      {
        label: this.resume() ? 'Resume' : 'Add your resume',
        done: !!this.resume(),
      },
      {
        label: 'Privacy notice',
        done: this.form.controls.accepted_privacy.value,
      },
      ...(this.needsConfirmation()
        ? [{ label: 'Confirm your email', done: false }]
        : []),
    ];
  });

  constructor() {
    // After a refresh the session loads a moment later, so wait for it.
    effect(() => {
      const user = this.auth.user();
      if (user?.role === UserRole.APPLICANT) {
        untracked(() => this.fillFromAccount(user));
      }
    });
  }
  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.careers
      .get(Number(this.id()))
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (posting: PublicJobPosting) => {
          // Signed-in staff can fetch closed postings; visitors get a 404.
          if (posting.status !== JobPostingStatus.OPEN) {
            this.isUnavailable.set(true);
            return;
          }
          this.posting.set(posting);
          this.title.setTitle(`Apply: ${posting.title} · TalentFlow`);
        },
        error: (err: unknown) => {
          const isNotFound =
            err instanceof HttpErrorResponse &&
            err.status === HttpStatusCode.NotFound;
          if (isNotFound) {
            this.isUnavailable.set(true);
          } else {
            this.loadError.set(
              apiErrorMessage(err, 'Could not load this role.'),
            );
          }
        },
      });
  }

  hasFieldError(field: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || this.hasSubmitted());
  }

  /** Outlines the privacy box after a Submit without it; the toast says why. */
  protected readonly showPrivacyError = computed(() => {
    this.formValue();
    return this.hasSubmitted() && !this.form.controls.accepted_privacy.value;
  });

  /**
   * "linkedin.com/in/juan" or "www.github.com/juan" gets https:// added,
   * since most people copy links without it. Anything with its own scheme
   * (like javascript:) is left as is, so the pattern still refuses it.
   */
  addLinkProtocol(): void {
    const control = this.form.controls.portfolio_url;
    const value = control.value.trim();
    if (value && !/^[a-z][a-z0-9+.-]*:/i.test(value)) {
      control.setValue(`https://${value}`);
    } else if (value !== control.value) {
      control.setValue(value);
    }
  }

  /**
   * Typed something or picked a resume, and it isn't sent yet. Leaving
   * asks first, so a long cover note isn't lost to a stray click.
   */
  hasUnsavedChanges(): boolean {
    // Saved but the resume didn't go: leaving now is how applications ended
    // up without one, so ask then too.
    if (this.saved) return this.step() !== ApplyStep.DONE;
    return this.form.dirty || !!this.resume();
  }

  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) event.preventDefault();
  }

  /** Sends the application, then the resume, in one chain. */
  submit(): void {
    this.addLinkProtocol();
    this.hasSubmitted.set(true);
    const posting = this.posting();
    const resume = this.resume();
    if (this.form.invalid || !resume || !posting) {
      this.form.markAllAsTouched();
      if (!this.form.controls.accepted_privacy.value) {
        this.toast.show(
          'Tick the box to agree to the privacy notice before you submit.',
        );
        this.privacyBox()?.nativeElement.focus();
      }
      return;
    }
    if (this.needsConfirmation()) {
      this.confirmNote.set(
        'Confirm your email first, then submit. Your answers stay filled in.',
      );
      return;
    }

    this.error.set(null);
    this.step.set(ApplyStep.SENDING);
    this.careers
      .apply(this.applicationBody(posting.id))
      .pipe(
        tap((response: ApplicationResponse) => this.keepSaved(response)),
        switchMap(() => this.uploadResume(resume)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => this.step.set(ApplyStep.DONE),
        error: (err: unknown) => this.showSendError(err),
      });
  }

  /** Emails a new confirmation link. */
  resendConfirmation(): void {
    this.isResending.set(true);
    this.auth
      .resendConfirmation()
      .pipe(
        finalize(() => this.isResending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ message }) => this.confirmNote.set(message),
        error: (err: unknown) =>
          this.confirmNote.set(
            apiErrorMessage(err, 'Could not send the link. Try again.'),
          ),
      });
  }

  /** "I've confirmed it": confirmed in another tab, so check again. */
  recheckConfirmation(): void {
    this.auth
      .refreshUser()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() =>
        this.confirmNote.set(
          this.needsConfirmation()
            ? 'Not confirmed yet. Open the link in the email, then try again.'
            : null,
        ),
      );
  }

  /** "Send resume again": the application is already saved. */
  retryUpload(): void {
    const resume = this.resume();
    if (!resume) return;
    this.error.set(null);
    this.uploadResume(resume)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.step.set(ApplyStep.DONE),
        error: (err: unknown) => this.showSendError(err),
      });
  }
  /**
   * Starts the form with the account's name. The email is the account's and
   * can't be changed: the API uses it, so My applications can find it.
   */
  private fillFromAccount(user: User): void {
    const { full_name, email } = this.form.controls;
    if (!full_name.value) {
      full_name.setValue(`${user.first_name} ${user.last_name}`);
    }
    email.setValue(user.email);
    email.disable();
    this.isFilled.set(true);
  }
  /** Leaves out optional fields the applicant skipped. */
  private applicationBody(postingId: number): ApplicationInput {
    const { phone, portfolio_url, cover_note, ...required } =
      this.form.getRawValue();
    return {
      job_posting_id: postingId,
      ...required,
      ...(phone.trim() && { phone }),
      ...(portfolio_url.trim() && { portfolio_url }),
      ...(cover_note.trim() && { cover_note }),
    };
  }

  private keepSaved({ application }: ApplicationResponse): void {
    this.saved = { applicationId: application.id };
    this.sentTo.set(this.form.controls.email.value.trim());
    this.form.disable();
  }

  private uploadResume(file: File): Observable<ResumeResponse> {
    if (!this.saved) throw new Error('The application has not been saved.');
    this.step.set(ApplyStep.UPLOADING);
    return this.careers.uploadResume(this.saved.applicationId, file);
  }

  /** Before the application is saved, retry all; after, only the resume. */
  private showSendError(err: unknown): void {
    if (this.saved) {
      this.step.set(ApplyStep.UPLOAD_FAILED);
      this.error.set(apiErrorMessage(err, 'Your resume did not upload.'));
    } else {
      this.step.set(ApplyStep.FORM);
      this.error.set(
        apiErrorMessage(err, 'Could not send your application. Try again.'),
      );
    }
  }
}
