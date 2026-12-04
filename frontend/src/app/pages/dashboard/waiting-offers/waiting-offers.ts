import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApplicantLink } from '../../../core/applications';
import { AppPath } from '../../../core/app-paths';
import { WaitingOffer } from '../../../core/dashboard';
import { initials } from '../../applications/initials';

/**
 * Offer recommendations still waiting for a manager, longest-waiting
 * first. Managers open each applicant to approve on their profile, where
 * they can see the whole picture; recruiters see theirs are waiting.
 */
@Component({
  selector: 'app-waiting-offers',
  imports: [DatePipe, RouterLink],
  templateUrl: './waiting-offers.html',
  styleUrl: './waiting-offers.scss',
})
export class WaitingOffers {
  readonly offers = input.required<WaitingOffer[]>();
  /** All waiting, which can be more than the rows listed. */
  readonly total = input.required<number>();
  /** True for recruiters: they wait on a manager instead of approving. */
  readonly isScoped = input(false);
  /** The board, filtered to everyone recommended. */
  readonly allLink = input.required<ApplicantLink>();

  protected readonly profilePath = AppPath.APPLICATIONS;
  protected readonly initials = initials;
  protected readonly more = computed(() => this.total() - this.offers().length);
}
