import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { catchError, EMPTY, finalize, from, switchMap, throwError } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { AuthService } from '../../core/auth/auth.service';
import { notBlank } from '../../shared/validators';
import { ApplicantAuth } from '../applicant-auth';

const NAME_MAX_LENGTH = 100;

/** Matches the API's sign-up answer; never says whether the email is used. */
export const ACCOUNT_MAY_EXIST =
  'Check your email. If you already have an account, we sent you a note about it.';

@Component({
  selector: 'app-applicant-register',
  imports: [ApplicantAuth, ReactiveFormsModule, RouterLink],
  templateUrl: './applicant-register.html',
  styleUrl: './applicant-register.scss',
})
export class ApplicantRegister {
  /** Where to go after signing up, e.g. back to /careers/3/apply. */
  readonly returnUrl = input<string>();

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);
  /** Shown when the email already had an account; see submit(). */
  readonly notice = signal<string | null>(null);
  readonly signInPath = AppPath.APPLICANT_LOGIN;
  readonly showPassword = signal(false);

  readonly form = inject(FormBuilder).nonNullable.group({
    first_name: [
      '',
      {
        validators: [
          Validators.required,
          notBlank,
          Validators.maxLength(NAME_MAX_LENGTH),
        ],
      },
    ],
    last_name: [
      '',
      {
        validators: [
          Validators.required,
          notBlank,
          Validators.maxLength(NAME_MAX_LENGTH),
        ],
      },
    ],
    email: ['', [Validators.required, Validators.email]],
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(8),
        Validators.pattern(/(?=.*[A-Za-z])(?=.*\d)/),
      ],
    ],
    accepted_privacy: [false, Validators.requiredTrue],
  });

  showError(field: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || control.dirty);
  }

  /** Creates the account, signs in with it, then opens the careers site. */
  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    this.error.set(null);
    this.notice.set(null);
    const { first_name, last_name, email, password, accepted_privacy } =
      this.form.getRawValue();
    this.auth
      .registerApplicant({
        first_name: first_name.trim(),
        last_name: last_name.trim(),
        email,
        password,
        accepted_privacy,
      })
      .pipe(
        switchMap(() =>
          this.auth.login({ email, password }).pipe(
            // Sign-up answers the same for a used email, so the sign-in
            // after it is what fails. Say what sign-up said, nothing more.
            catchError((err: unknown) => {
              if (
                err instanceof HttpErrorResponse &&
                (err.status === 401 || err.status === 403)
              ) {
                this.notice.set(ACCOUNT_MAY_EXIST);
                return EMPTY;
              }
              return throwError(() => err);
            }),
          ),
        ),
        switchMap(() =>
          from(this.router.navigateByUrl(this.returnUrl() || AppPath.CAREERS)),
        ),
        finalize(() => this.submitting.set(false)),
      )
      .subscribe({
        error: (err: unknown) =>
          this.error.set(
            apiErrorMessage(err, 'Could not create your account. Try again.'),
          ),
      });
  }
}
