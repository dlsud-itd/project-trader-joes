import { DatePipe, DecimalPipe } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { autoRefresh } from '../../core/auto-refresh';
import {
  ApplicantLink,
  applicantLink,
  ApplicantLinkFilters,
  CLOSED_STAGES,
  KanbanStage,
} from '../../core/applications';
import { AuthService } from '../../core/auth/auth.service';
import { DashboardService, DashboardSummary } from '../../core/dashboard';
import { PipelineOverview } from './pipeline-overview';
import { UnansweredOffers } from './unanswered-offers';
import { WaitingOffers } from './waiting-offers';
import { PipelineHealth } from './pipeline-health';

/** Hours (24h clock) where the greeting changes. */
const AFTERNOON_STARTS_AT = 12;
const EVENING_STARTS_AT = 18;

/** After this long, explain that the free-tier API may be waking up. */
const SLOW_LOAD_MS = 5000;

const LOAD_FAILED_MESSAGE = 'Could not load the dashboard.';

/** One summary card at the top. Postings open the Job postings page. */
export type MetricCard = {
  id: 'postings' | 'candidates' | 'new' | 'awaiting';
  label: string;
  value: number;
  /** A supporting number, e.g. "2 closed"; left out when there is none. */
  hint?: string;
  link: ApplicantLink;
};

/**
 * Recruiter dashboard (WBS 4.5.4.1): open postings, candidates, and how
 * many applicants sit in each pipeline stage. Managers see every posting;
 * recruiters see the postings they are assigned to. Every number links to
 * the Applications page with the matching filter already applied.
 */
@Component({
  selector: 'app-dashboard',
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    PipelineOverview,
    WaitingOffers,
    UnansweredOffers,
    PipelineHealth,
  ],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit {
  private readonly dashboardApi = inject(DashboardService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthService);

  /** Set to 1 when roleGuard redirects here. */
  readonly denied = input<string>();

  protected readonly summary = signal<DashboardSummary | null>(null);
  protected readonly isLoading = signal(true);
  protected readonly isSlow = signal(false);
  protected readonly loadError = signal<string | null>(null);

  protected readonly greeting = computed(() => {
    const hour = new Date().getHours();
    let part = 'Good evening';
    if (hour < AFTERNOON_STARTS_AT) part = 'Good morning';
    else if (hour < EVENING_STARTS_AT) part = 'Good afternoon';
    return `${part}, ${this.auth.user()?.first_name ?? ''}`;
  });

  /** Recruiters' links narrow Applications to their own postings. */
  protected readonly isScoped = computed(
    () => this.summary()?.scope === 'assigned',
  );

  /** A recruiter with no assignments has nothing to show yet. */
  protected readonly hasNoPostings = computed(
    () => this.isScoped() && this.summary()?.postings.total === 0,
  );

  /** The board, showing only applicants waiting 7+ days in one stage. */
  protected readonly stuckLink: ApplicantLink = {
    path: AppPath.APPLICATIONS,
    queryParams: {
      ...applicantLink({ review: 'waiting' }).queryParams,
      view: 'board',
    },
  };
  /** The board, showing everyone at Offer. */
  protected readonly offersLink: ApplicantLink = {
    path: AppPath.APPLICATIONS,
    queryParams: {
      ...applicantLink({ stage: KanbanStage.OFFER }).queryParams,
      view: 'board',
    },
  };
  /** The board, showing only applicants recommended for an offer. */
  protected readonly approvalsLink: ApplicantLink = {
    path: AppPath.APPLICATIONS,
    queryParams: {
      ...applicantLink({ review: 'recommended' }).queryParams,
      view: 'board',
    },
  };

  protected readonly cards = computed<MetricCard[]>(() => {
    const s = this.summary();
    if (!s) return [];
    const closed = CLOSED_STAGES.reduce(
      (sum: number, stage: KanbanStage) => sum + this.stageCount(s, stage),
      0,
    );
    const active = s.candidates.total - closed;
    return [
      {
        id: 'postings',
        label: 'Open job postings',
        value: s.postings.open,
        hint: `${s.postings.closed} closed ${s.postings.closed === 1 ? 'posting' : 'postings'}`,
        link: { path: AppPath.POSTINGS, queryParams: {} },
      },
      {
        id: 'candidates',
        label: 'All applicants',
        value: s.candidates.total,
        hint: `${active} still in progress, ${closed} closed`,
        link: this.link({}),
      },
      {
        id: 'new',
        label: 'New applicants',
        value: s.candidates.new_this_week,
        hint: 'Applied in the last 7 days',
        link: this.link({ appliedWithinDays: 7 }),
      },
      {
        id: 'awaiting',
        label: 'Need your rating',
        value: s.candidates.awaiting_your_rating,
        hint: "Applicants you haven't rated yet",
        link: this.link({ review: 'unrated' }),
      },
    ];
  });

  constructor() {
    autoRefresh(() => this.refresh());
  }

  ngOnInit(): void {
    this.load();
  }

  /** New numbers in the background, with no loading state. */
  private refresh(): void {
    if (this.isLoading()) return;
    this.dashboardApi
      .summary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary: DashboardSummary) => {
          this.summary.set(summary);
          this.loadError.set(null);
        },
        // A failed background check keeps what's showing.
        error: () => undefined,
      });
  }

  load(): void {
    this.isLoading.set(true);
    this.isSlow.set(false);
    this.loadError.set(null);
    const slow = setTimeout(() => this.isSlow.set(true), SLOW_LOAD_MS);
    this.dashboardApi
      .summary()
      .pipe(
        finalize(() => {
          clearTimeout(slow);
          this.isLoading.set(false);
          this.isSlow.set(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (summary: DashboardSummary) => this.summary.set(summary),
        error: (err: unknown) =>
          this.loadError.set(apiErrorMessage(err, LOAD_FAILED_MESSAGE)),
      });
  }

  private link(filters: ApplicantLinkFilters): ApplicantLink {
    return applicantLink(filters);
  }

  private stageCount(s: DashboardSummary, stage: KanbanStage): number {
    return s.stages.find((x) => x.stage === stage)?.count ?? 0;
  }
}
