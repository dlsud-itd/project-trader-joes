import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApplicantLink, noAnswerFor } from '../../../core/applications';
import { AppPath } from '../../../core/app-paths';
import { UnansweredOffer } from '../../../core/dashboard';
import { initials } from '../../applications/initials';

/**
 * Offers the applicant hasn't accepted or declined yet, longest-waiting
 * first, so the team knows whom to follow up with. If the applicant said no
 * by phone or email, staff mark them Declined on the board.
 */
@Component({
  selector: 'app-unanswered-offers',
  imports: [DatePipe, RouterLink],
  templateUrl: './unanswered-offers.html',
  styleUrl: '../waiting-offers/waiting-offers.scss',
})
export class UnansweredOffers {
  readonly offers = input.required<UnansweredOffer[]>();
  /** All unanswered, which can be more than the rows listed. */
  readonly total = input.required<number>();
  /** The board, showing everyone at Offer. */
  readonly allLink = input.required<ApplicantLink>();

  protected readonly profilePath = AppPath.APPLICATIONS;
  protected readonly initials = initials;
  protected readonly noAnswerFor = noAnswerFor;
  protected readonly more = computed(() => this.total() - this.offers().length);
}
