import { Component, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { AuthService } from '../../core/auth/auth.service';

/**
 * Opened from the "confirm your email" email: /verify-email?token=…
 * Confirms straight away; there is nothing to fill in.
 */
@Component({
  selector: 'app-confirm-email',
  imports: [RouterLink],
  templateUrl: './confirm-email.html',
  host: { class: 'tf-solo' },
})
export class ConfirmEmail implements OnInit {
  private readonly auth = inject(AuthService);

  readonly token = input<string>();

  protected readonly careersPath = AppPath.CAREERS;
  protected readonly loginPath = AppPath.APPLICANT_LOGIN;
  protected readonly isSignedIn = this.auth.isAuthenticated;
  protected readonly status = signal<'working' | 'done' | 'failed'>('working');
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    if (!this.token()) {
      this.status.set('failed');
      this.error.set(
        'This link is missing its code. Open the link from the email again.',
      );
      return;
    }
    this.auth.confirmEmail(this.token()!).subscribe({
      next: () => {
        this.status.set('done');
        // If they're signed in here, the apply page should know at once.
        this.auth.refreshUser().subscribe();
      },
      error: (err: unknown) => {
        this.status.set('failed');
        this.error.set(
          apiErrorMessage(err, 'Could not confirm your email. Try again.'),
        );
      },
    });
  }
}
