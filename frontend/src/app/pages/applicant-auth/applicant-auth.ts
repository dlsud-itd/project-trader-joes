import { Component, input } from '@angular/core';

/** The sample application in the panel, as an applicant would track it. */
const SAMPLE_STEPS = [
  { label: 'Submitted', state: 'done' },
  { label: 'Under review', state: 'done' },
  { label: 'Interview', state: 'current' },
  { label: 'Offer', state: 'next' },
] as const;

/**
 * Shared frame for the applicant Sign in and Create account pages: a dark
 * panel showing what an account is for (following applications), and the
 * page's form beside it. Matches the staff sign-in look, inside the careers
 * site.
 */
@Component({
  selector: 'app-applicant-auth',
  templateUrl: './applicant-auth.html',
  styleUrl: './applicant-auth.scss',
})
export class ApplicantAuth {
  readonly heading = input.required<string>();

  protected readonly steps = SAMPLE_STEPS;
}
