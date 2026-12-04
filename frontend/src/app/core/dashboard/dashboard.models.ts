import { KanbanStage } from '../applications';
import { JobPostingStatus } from '../job-postings';

/** Applicants per stage. Every stage is present, zeros included. */
export type StageCounts = Record<KanbanStage, number>;

/** One posting under the stage chart. */
export type PostingMetrics = {
  id: number;
  title: string;
  department: string;
  status: JobPostingStatus;
  candidates: number;
  /** Everyone except Hired, Declined and Rejected. */
  active: number;
  stages: StageCounts;
};

/** An offer recommendation still waiting for a manager. */
export type WaitingOffer = {
  application_id: number;
  full_name: string;
  posting_title: string;
  /** The recruiter; null if their account was deleted. */
  recommended_by: string | null;
  /** Why they recommend them. */
  note: string;
  recommended_at: string;
};

/** An offer the applicant hasn't accepted or declined yet. */
export type UnansweredOffer = {
  application_id: number;
  full_name: string;
  posting_title: string;
  /** When they were moved to Offer. */
  offered_at: string;
};

/** GET /api/dashboard. */
export type DashboardSummary = {
  /** `all` for managers; `assigned` when it covers a recruiter's postings. */
  scope: 'all' | 'assigned';
  postings: { open: number; closed: number; total: number };
  candidates: {
    total: number;
    /** Applied in the last 7 days. */
    new_this_week: number;
    /** Not rejected, and not rated by you yet. */
    awaiting_your_rating: number;
  };
  /**
   * Offer recommendations waiting for a manager: managers approve them;
   * recruiters see how many are waiting.
   */
  offers_to_approve: number;
  /** The longest-waiting of those, oldest first, up to 5. */
  waiting_offers: WaitingOffer[];
  /** Offers the applicant hasn't answered yet. */
  offers_unanswered?: number;
  /** The longest-waiting of those, oldest first, up to 5. */
  unanswered_offers?: UnansweredOffer[];
  /** Still in the running but in the same stage for 7+ days. */
  stuck: number;
  /** Why people were rejected, most common first. */
  reject_reasons: { reason: string; count: number }[];
  /** Board order: Applied, Screening, Interview, Offer, Hired, Declined, Rejected. */
  stages: { stage: KanbanStage; count: number }[];
  /** Open postings first, then the busiest. */
  by_posting: PostingMetrics[];
  generated_at: string;
};

/** Share of `part` in `whole`, 0–100, rounded; 0 when there is no whole. */
export function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}
