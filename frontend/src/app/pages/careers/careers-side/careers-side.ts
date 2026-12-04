import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppPath } from '../../../core/app-paths';
import {
  ApplicantStatus,
  MyApplication,
  statusTone,
} from '../../../core/applications';
import { interviewWhen } from '../../../core/interviews';

/** Applications listed in the card; View all shows the rest. */
const SHOWN = 3;

/** Lower comes first: what needs the applicant now, then what's moving. */
const STATUS_RANK: Record<ApplicantStatus, number> = {
  [ApplicantStatus.OFFER]: 0,
  [ApplicantStatus.INTERVIEW]: 2,
  [ApplicantStatus.OFFER_ACCEPTED]: 3,
  [ApplicantStatus.UNDER_REVIEW]: 4,
  [ApplicantStatus.SUBMITTED]: 5,
  [ApplicantStatus.OFFER_DECLINED]: 6,
  [ApplicantStatus.CLOSED]: 7,
};

/** An offer to answer, then a booked interview, then the rest by stage. */
function rank(app: MyApplication): number {
  if (app.can_respond) return 0;
  if (app.next_interview) return 1;
  return STATUS_RANK[app.status] ?? 8;
}

/**
 * The most relevant first: by rank, then the soonest interview, then the
 * newest application.
 */
export function byRelevance(a: MyApplication, b: MyApplication): number {
  const byRank = rank(a) - rank(b);
  if (byRank) return byRank;
  if (a.next_interview && b.next_interview) {
    return (
      Date.parse(a.next_interview.scheduled_at) -
      Date.parse(b.next_interview.scheduled_at)
    );
  }
  return Date.parse(b.submitted_at) - Date.parse(a.submitted_at);
}

/**
 * Beside the open roles: the applicant's own applications (or a sign-in
 * prompt when signed out), and how applying works.
 */
@Component({
  selector: 'app-careers-side',
  imports: [RouterLink],
  templateUrl: './careers-side.html',
  styleUrl: './careers-side.scss',
})
export class CareersSide {
  /** Null when nobody (or a staff member) is signed in. */
  readonly applications = input<MyApplication[] | null>(null);

  protected readonly paths = AppPath;
  protected readonly statusTone = statusTone;

  protected readonly when = interviewWhen;

  protected readonly shown = computed(() =>
    [...(this.applications() ?? [])].sort(byRelevance).slice(0, SHOWN),
  );
  protected readonly offersToAnswer = computed(
    () =>
      (this.applications() ?? []).filter((a: MyApplication) => a.can_respond)
        .length,
  );
  protected readonly atInterview = computed(
    () =>
      (this.applications() ?? []).filter(
        (a: MyApplication) => a.status === ApplicantStatus.INTERVIEW,
      ).length,
  );
}
