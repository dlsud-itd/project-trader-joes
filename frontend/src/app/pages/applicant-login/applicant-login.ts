import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize, from, switchMap } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { AuthService } from '../../core/auth/auth.service';
import { isWrongPortal } from '../../core/auth/wrong-portal';
import { ApplicantAuth } from '../applicant-auth';

@Component({
  selector: 'app-applicant-login',
  imports: [ApplicantAuth, ReactiveFormsModule, RouterLink],
  templateUrl: './applicant-login.html',
  styleUrl: './applicant-login.scss',
})
export class ApplicantLogin implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Bound from the URL, e.g. /careers/login?returnUrl=/careers/3/apply */
  readonly returnUrl = input<string>();
  /** Filled in when sent here from the other sign-in page. */
  readonly email = input<string>();
  /** The account belongs on the other sign-in page. */
  protected readonly isWrongPortal = signal(false);
  protected readonly otherLogin = AppPath.LOGIN;
  protected readonly forgotPath = AppPath.FORGOT_PASSWORD;

  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);
  readonly showPassword = signal(false);

  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  showError(field: 'email' | 'password'): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || control.dirty);
  }

  ngOnInit(): void {
    const email = this.email();
    if (email) this.form.controls.email.setValue(email);
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    this.error.set(null);
    this.isWrongPortal.set(false);
    this.auth
      .login({ ...this.form.getRawValue(), portal: 'applicant' })
      .pipe(
        switchMap(() =>
          from(this.router.navigateByUrl(this.returnUrl() || AppPath.CAREERS)),
        ),
        finalize(() => this.submitting.set(false)),
      )
      .subscribe({
        error: (err: unknown) => {
          if (isWrongPortal(err)) {
            this.isWrongPortal.set(true);
            return;
          }
          this.error.set(apiErrorMessage(err, 'Sign-in failed. Try again.'));
        },
      });
  }
}
