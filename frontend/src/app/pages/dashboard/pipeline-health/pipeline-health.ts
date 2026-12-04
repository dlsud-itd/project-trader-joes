import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApplicantLink, STUCK_DAYS } from '../../../core/applications';

/**
 * Under the pipeline: who has sat in one stage too long, and why people
 * were rejected (from the reason picked when rejecting).
 */
@Component({
  selector: 'app-pipeline-health',
  imports: [RouterLink],
  templateUrl: './pipeline-health.html',
  styleUrl: './pipeline-health.scss',
})
export class PipelineHealth {
  /** Applicants in the same open stage for STUCK_DAYS days or more. */
  readonly stuck = input.required<number>();
  readonly reasons = input.required<{ reason: string; count: number }[]>();
  /** The board, filtered to the waiting applicants. */
  readonly stuckLink = input.required<ApplicantLink>();

  protected readonly days = STUCK_DAYS;
  protected readonly totalRejected = computed(() =>
    this.reasons().reduce((sum, r) => sum + r.count, 0),
  );

  protected share(count: number): number {
    const total = this.totalRejected();
    return total ? Math.round((count / total) * 100) : 0;
  }
}
