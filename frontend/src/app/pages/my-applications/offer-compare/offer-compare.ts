import { Component, computed, input, output } from '@angular/core';
import {
  ApplicantStatus,
  MyApplication,
  OfferResponse,
} from '../../../core/applications';
import { formatPay } from '../../../core/job-postings';
import { OfferHighlights, offerHighlights } from './offer-highlights';

/** Accept or Decline picked from the comparison. */
export type CompareAnswer = { app: MyApplication; response: OfferResponse };

/**
 * The applicant's offers side by side: pay, job type, work setup, where,
 * what the role is, and what it asks for. Answering goes back to the page,
 * which asks to confirm.
 */
@Component({
  selector: 'app-offer-compare',
  templateUrl: './offer-compare.html',
  styleUrl: './offer-compare.scss',
})
export class OfferCompare {
  /** Open offers and the accepted one. */
  readonly offers = input.required<MyApplication[]>();
  /** Once an offer is accepted, the others can only be declined. */
  readonly hasAccepted = input(false);
  readonly answer = output<CompareAnswer>();
  readonly closed = output<void>();

  /** Pros and cons for each offer, from comparing it with the others. */
  protected readonly highlights = computed(() =>
    offerHighlights(this.offers()),
  );
  protected readonly NONE: OfferHighlights = { pros: [], cons: [] };

  protected readonly OfferResponse = OfferResponse;
  protected readonly ACCEPTED = ApplicantStatus.OFFER_ACCEPTED;

  /** "Full-time · Hybrid · Makati City", leaving out what isn't given. */
  protected meta(app: MyApplication): string {
    return [
      app.posting_employment_type,
      app.posting_work_setup,
      app.posting_location,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  protected pay(app: MyApplication): string | null {
    return formatPay(app.posting_salary_min, app.posting_salary_max);
  }

  /** The posting's requirements, one per line, without list markers. */
  protected requirementsOf(app: MyApplication): string[] {
    return app.posting_requirements
      .split(String.fromCharCode(10))
      .map((line: string) => line.replace(/^[-*•]\s*/, '').trim())
      .filter(Boolean);
  }
}
