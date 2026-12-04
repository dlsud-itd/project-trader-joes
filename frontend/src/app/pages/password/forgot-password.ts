import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { AuthService } from '../../core/auth/auth.service';

/**
 * "Forgot password?": asks for the email and sends a reset link. Says the
 * same thing whether or not the email has an account.
 */
@Component({
  selector: 'app-forgot-password',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './forgot-password.html',
  host: { class: 'tf-solo' },
})
export class ForgotPassword implements OnInit {
  private readonly auth = inject(AuthService);

  /** Filled in from the sign-in page, e.g. ?email=ana@example.com&from=staff */
  readonly email = input<string>();
  readonly from = input<string>();

  protected readonly sent = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly isSending = signal(false);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });

  protected signInPath(): string {
    return this.from() === 'staff' ? AppPath.LOGIN : AppPath.APPLICANT_LOGIN;
  }

  ngOnInit(): void {
    const email = this.email();
    if (email) this.form.controls.email.setValue(email);
  }

  protected showError(): boolean {
    const c = this.form.controls.email;
    return c.invalid && (c.touched || c.dirty);
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.isSending.set(true);
    this.error.set(null);
    this.auth
      .forgotPassword(this.form.getRawValue().email)
      .pipe(finalize(() => this.isSending.set(false)))
      .subscribe({
        next: (res) => this.sent.set(res.message),
        error: (err: unknown) =>
          this.error.set(
            apiErrorMessage(err, 'Could not send the link. Try again.'),
          ),
      });
  }
}
