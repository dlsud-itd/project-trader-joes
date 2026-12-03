import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppPath } from '../../../core/app-paths';
import {
  ApplicantStatus,
  MyApplication,
  statusTone,
} from '../../../core/applications';

/** Applications listed in the card; View all shows the rest. */
const SHOWN = 3;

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

  protected readonly shown = computed(() =>
    (this.applications() ?? []).slice(0, SHOWN),
  );
  protected readonly atInterview = computed(
    () =>
      (this.applications() ?? []).filter(
        (a: MyApplication) => a.status === ApplicantStatus.INTERVIEW,
      ).length,
  );
}
