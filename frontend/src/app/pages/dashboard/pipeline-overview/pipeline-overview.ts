import { DecimalPipe } from '@angular/common';
import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  ApplicantLink,
  applicantLink,
  CLOSED_STAGES,
  KanbanStage,
} from '../../../core/applications';
import { percent, PostingMetrics } from '../../../core/dashboard';
import { AppPath } from '../../../core/app-paths';

/** How many postings show before "Show more". */
export const POSTINGS_SHOWN = 5;

/** The stages still in the running, in board order. */
export const OPEN_STAGES: readonly KanbanStage[] = [
  KanbanStage.APPLIED,
  KanbanStage.SCREENING,
  KanbanStage.INTERVIEW,
  KanbanStage.OFFER,
];

/** One stage card: how many are in it and their share of the active ones. */
export type StageCard = {
  stage: KanbanStage;
  /** "01" to "04", the stage's place in the pipeline. */
  step: string;
  count: number;
  /** Share of active candidates (everyone but Declined and Rejected), 0–100. */
  share: number;
};

/**
 * The dashboard's pipeline (WBS 4.5.4.1): a card per open stage plus a
 * Rejected row, and the postings beside it. Picking a stage narrows the
 * postings to those with candidates in it; picking a posting shows the
 * stages for that posting only. Picking it again clears it.
 */
@Component({
  selector: 'app-pipeline-overview',
  imports: [DecimalPipe, RouterLink],
  templateUrl: './pipeline-overview.html',
  styleUrl: './pipeline-overview.scss',
})
export class PipelineOverview {
  /** Board order, Rejected last; the whole pipeline's counts. */
  readonly stages = input.required<{ stage: KanbanStage; count: number }[]>();
  /** Open postings first, then the busiest. */
  readonly postings = input.required<PostingMetrics[]>();
  /** Recruiter numbers: links add "my postings". */
  readonly scoped = input(false);

  protected readonly selectedStage = signal<KanbanStage | null>(null);
  protected readonly focusedId = signal<number | null>(null);
  protected readonly showAll = signal(false);

  protected readonly focused = computed(
    () => this.postings().find((p) => p.id === this.focusedId()) ?? null,
  );

  /** Counts per stage: the focused posting's, or the whole pipeline's. */
  private readonly counts = computed<Record<KanbanStage, number>>(() => {
    const posting = this.focused();
    if (posting) return posting.stages;
    const all = {} as Record<KanbanStage, number>;
    for (const { stage, count } of this.stages()) all[stage] = count;
    return all;
  });

  private readonly active = computed(() =>
    OPEN_STAGES.reduce((sum, stage) => sum + this.count(stage), 0),
  );
  protected readonly total = computed(
    () =>
      this.active() +
      CLOSED_STAGES.reduce((sum, stage) => sum + this.count(stage), 0),
  );
  /** Declined and Rejected rows; their share is of everyone. */
  protected readonly closedRows = computed(() =>
    CLOSED_STAGES.map((stage) => ({
      stage,
      count: this.count(stage),
      share: percent(this.count(stage), this.total()),
    })),
  );

  protected readonly cards = computed<StageCard[]>(() =>
    OPEN_STAGES.map((stage, i) => ({
      stage,
      step: String(i + 1).padStart(2, '0'),
      count: this.count(stage),
      share: percent(this.count(stage), this.active()),
    })),
  );

  /**
   * Postings with applicants; the empty ones are summed up in one line so
   * the list stays short. With a stage picked: only postings with someone
   * in that stage, most first.
   */
  protected readonly matching = computed(() => {
    const stage = this.selectedStage();
    if (!stage) return this.postings().filter((p) => p.candidates > 0);
    return this.postings()
      .filter((p) => p.stages[stage] > 0)
      .sort((a, b) => b.stages[stage] - a.stages[stage]);
  });
  protected readonly shown = computed(() =>
    this.showAll() ? this.matching() : this.matching().slice(0, POSTINGS_SHOWN),
  );
  protected readonly hidden = computed(
    () => this.matching().length - this.shown().length,
  );
  /** Postings nobody has applied to yet (listed on Job postings instead). */
  protected readonly withoutApplicants = computed(
    () => this.postings().filter((p) => p.candidates === 0).length,
  );
  protected readonly postingsPath = AppPath.POSTINGS;
  protected readonly postingsShown = POSTINGS_SHOWN;

  /** What the footer's "Open in Applications" link opens. */
  protected readonly footerLink = computed<ApplicantLink | null>(() => {
    const stage = this.selectedStage();
    const posting = this.focused();
    if (stage) return this.link({ stage });
    if (posting) return this.link({ postingId: posting.id });
    return null;
  });

  protected pickStage(stage: KanbanStage): void {
    this.focusedId.set(null);
    this.selectedStage.update((s) => (s === stage ? null : stage));
  }

  protected pickPosting(posting: PostingMetrics): void {
    this.selectedStage.set(null);
    this.focusedId.update((id) => (id === posting.id ? null : posting.id));
  }

  protected clear(): void {
    this.selectedStage.set(null);
    this.focusedId.set(null);
  }

  /** The stages with someone in them, for a posting's bar and counts. */
  protected postingStages(posting: PostingMetrics): KanbanStage[] {
    return [...OPEN_STAGES, ...CLOSED_STAGES].filter(
      (s) => posting.stages[s] > 0,
    );
  }

  private count(stage: KanbanStage): number {
    return this.counts()[stage] ?? 0;
  }

  private link(filters: { stage?: KanbanStage; postingId?: number }) {
    return applicantLink({ ...filters, mine: this.scoped() || undefined });
  }
}
