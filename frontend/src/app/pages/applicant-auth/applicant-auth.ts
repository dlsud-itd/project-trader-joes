import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppPath } from '../../core/app-paths';

/** The example application on the panel, moving through the stages. */
const SAMPLE_STEPS = [
  { label: 'Submitted', state: 'done' },
  { label: 'Screening', state: 'done' },
  { label: 'Interview', state: 'current' },
  { label: 'Offer', state: 'next' },
] as const;

/**
 * Full-screen frame for the applicant Sign in and Create account pages: a
 * dark panel on the left showing what an account is for, and the page's
 * form on the right under Sign in / Create account tabs.
 */
@Component({
  selector: 'app-applicant-auth',
  imports: [RouterLink],
  templateUrl: './applicant-auth.html',
  styleUrl: './applicant-auth.scss',
})
export class ApplicantAuth {
  readonly heading = input.required<string>();
  readonly subtitle = input.required<string>();
  /** Which tab is open. */
  readonly mode = input.required<'login' | 'register'>();
  /** Kept when switching tabs, e.g. back to /careers/3/apply. */
  readonly returnUrl = input<string>();

  protected readonly paths = AppPath;
  protected readonly steps = SAMPLE_STEPS;
  protected readonly tabParams = computed(() => ({
    returnUrl: this.returnUrl() || null,
  }));
}
