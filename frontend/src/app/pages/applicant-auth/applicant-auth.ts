import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppPath } from '../../core/app-paths';
import { ApplicantShowcase } from './applicant-showcase';

/**
 * Full-screen frame for the applicant Sign in and Create account pages: the
 * showcase panel on the left, and the page's form on the right under
 * Sign in / Create account tabs. The form side uses the shared .tf-auth
 * styles, so it matches staff sign-in.
 */
@Component({
  selector: 'app-applicant-auth',
  imports: [ApplicantShowcase, RouterLink],
  templateUrl: './applicant-auth.html',
  styleUrl: './applicant-auth.scss',
  host: { class: 'tf-auth' },
})
export class ApplicantAuth {
  readonly heading = input.required<string>();
  readonly subtitle = input.required<string>();
  /** Which tab is open. */
  readonly mode = input.required<'login' | 'register'>();
  /** Kept when switching tabs, e.g. back to /careers/3/apply. */
  readonly returnUrl = input<string>();

  protected readonly paths = AppPath;
  protected readonly tabParams = computed(() => ({
    returnUrl: this.returnUrl() || null,
  }));
}
