import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize, from, switchMap } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { LogoutReason } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { isWrongPortal } from '../../core/auth/wrong-portal';
import { LoginShowcase } from './login-showcase';

type LoginField = 'email' | 'password';

const SIGN_IN_FAILED_MESSAGE = 'Sign-in failed. Try again.';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink, LoginShowcase],
  templateUrl: './login.html',
  styleUrl: './login.scss',
  host: { class: 'tf-auth' },
})
export class Login implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Bound from the URL, e.g. /login?reason=expired&returnUrl=/team */
  readonly reason = input<string>();
  readonly returnUrl = input<string>();
  /** Filled in when sent here from the other sign-in page. */
  readonly email = input<string>();
  /** The account belongs on the other sign-in page. */
  protected readonly isWrongPortal = signal(false);
  protected readonly otherLogin = AppPath.APPLICANT_LOGIN;
  protected readonly forgotPath = AppPath.FORGOT_PASSWORD;

  protected readonly LogoutReason = LogoutReason;

  readonly isSubmitting = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly isPasswordVisible = signal(false);
  /** Warns before a wrong password, since the field hides what's typed. */
  readonly isCapsLockOn = signal(false);
  /** Briefly true after a failed sign-in, to shake the form. */
  readonly isShaking = signal(false);

  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', { validators: [Validators.required, Validators.email] }],
    password: ['', { validators: [Validators.required] }],
  });

  shouldShowError(field: LoginField): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || control.dirty);
  }

  protected checkCapsLock(event: KeyboardEvent): void {
    this.isCapsLockOn.set(event.getModifierState?.('CapsLock') ?? false);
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
    this.isSubmitting.set(true);
    this.errorMessage.set(null);
    this.isWrongPortal.set(false);
    this.auth
      .login({ ...this.form.getRawValue(), portal: 'staff' })
      .pipe(
        switchMap(() =>
          from(
            this.router.navigateByUrl(this.returnUrl() || AppPath.DASHBOARD),
          ),
        ),
        finalize(() => this.isSubmitting.set(false)),
      )
      .subscribe({
        error: (err: unknown) => {
          if (isWrongPortal(err)) {
            this.isWrongPortal.set(true);
            return;
          }
          this.errorMessage.set(apiErrorMessage(err, SIGN_IN_FAILED_MESSAGE));
          this.isShaking.set(true);
        },
      });
  }
}
