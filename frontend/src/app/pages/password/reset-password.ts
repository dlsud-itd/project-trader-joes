import { Component, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { AuthService } from '../../core/auth/auth.service';
import {
  NEW_PASSWORD_HINT,
  NEW_PASSWORD_VALIDATORS,
} from '../../core/auth/password-rules';

/** Opened from the reset email: /reset-password?token=… */
@Component({
  selector: 'app-reset-password',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './reset-password.html',
  host: { class: 'tf-solo' },
})
export class ResetPassword {
  private readonly auth = inject(AuthService);

  readonly token = input<string>();
  /** "staff" on links sent to staff accounts, so they get the staff sign-in. */
  readonly from = input<string>();

  protected readonly hint = NEW_PASSWORD_HINT;
  protected readonly forgotPath = AppPath.FORGOT_PASSWORD;
  protected readonly isStaff = computed(() => this.from() === 'staff');
  protected readonly signInPath = computed(() =>
    this.isStaff() ? AppPath.LOGIN : AppPath.APPLICANT_LOGIN,
  );
  protected readonly isDone = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly isSaving = signal(false);
  protected readonly showPassword = signal(false);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    password: ['', NEW_PASSWORD_VALIDATORS],
  });

  protected showError(): boolean {
    const c = this.form.controls.password;
    return c.invalid && (c.touched || c.dirty);
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.isSaving.set(true);
    this.error.set(null);
    this.auth
      .resetPassword(this.token() ?? '', this.form.getRawValue().password)
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => this.isDone.set(true),
        error: (err: unknown) =>
          this.error.set(
            apiErrorMessage(err, 'Could not change the password. Try again.'),
          ),
      });
  }
}
