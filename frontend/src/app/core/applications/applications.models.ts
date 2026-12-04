import type { OfferRecommendation } from './offer-recommendations';
import type { ApplicantInterview } from '../interviews/interviews.models';
import { AiScreening } from '../ai-screenings';
import { ResumeSummary } from '../resumes';
import { RatingAverage } from '../reviews';

/** Pipeline stages, in board order. Values match what the API sends. */
export enum KanbanStage {
  APPLIED = 'Applied',
  SCREENING = 'Screening',
  INTERVIEW = 'Interview',
  OFFER = 'Offer',
  /** The applicant accepted the offer. */
  HIRED = 'Hired',
  REJECTED = 'Rejected',
  /** The applicant turned the offer down. */
  DECLINED = 'Declined',
}

/** Every stage, in board order (one board column each). */
export const KANBAN_STAGES: readonly KanbanStage[] = Object.values(KanbanStage);

/** Out of the pipeline: the applicant or the team said no. */
export const CLOSED_STAGES: readonly KanbanStage[] = [
  KanbanStage.DECLINED,
  KanbanStage.REJECTED,
];

/** The process is over, either way: hired or out. */
export const FINISHED_STAGES: readonly KanbanStage[] = [
  KanbanStage.HIRED,
  ...CLOSED_STAGES,
];

/** The saved stage from PATCH /api/applications/:id/stage. */
export type StageUpdate = {
  id: number;
  kanban_stage: KanbanStage;
  updated_at: string;
};

/** Response body of PATCH /api/applications/:id/stage. */
export type StageUpdateResponse = {
  message: string;
  application: StageUpdate;
};

/** One application in GET /api/applications and /api/applications/:id. */
export type ApplicationRow = {
  id: number;
  job_posting_id: number;
  posting_title: string;
  full_name: string;
  email: string;
  phone: string | null;
  portfolio_url: string | null;
  cover_note: string | null;
  kanban_stage: KanbanStage;
  /** The applicant's answer to an offer; null until they answer. */
  offer_response: OfferResponse | null;
  offer_responded_at: string | null;
  submitted_at: string;
  /** Null when the applicant's upload never finished; screening needs one. */
  resume: ResumeSummary | null;
  /** Null until the resume has been screened. */
  screening: AiScreening | null;
  /** The posting's requirements changed since it was scored. */
  screening_outdated?: boolean;
  /** When they moved into their current stage (or applied). */
  stage_since?: string;
  /** The team's average star rating; `average` is null until someone rates. */
  rating: RatingAverage;
  /** Your own stars on this applicant; null if you haven't rated. */
  my_rating: number | null;
  /** How many shared notes the team has left. */
  note_count: number;
  /** The next interview that isn't cancelled or over; null when none. */
  next_interview?: ApplicantInterview | null;
  /** The latest offer recommendation (pending or decided); null when none. */
  offer_recommendation?: OfferRecommendation | null;
};

/**
 * How a stage is worded for the applicant (GET /api/applications/mine).
 * Values match APPLICANT_STATUS_LABELS in the backend.
 */
export enum ApplicantStatus {
  SUBMITTED = 'Submitted',
  UNDER_REVIEW = 'Under review',
  INTERVIEW = 'Interview',
  OFFER = 'Offer',
  OFFER_ACCEPTED = 'Offer accepted',
  OFFER_DECLINED = 'Offer declined',
  CLOSED = 'Closed',
}

/** One of the signed-in applicant's own applications. */
export type MyApplication = {
  id: number;
  job_posting_id: number;
  posting_title: string;
  posting_department: string;
  /** Where the role is, and what the posting says, for comparing offers. */
  posting_location: string;
  posting_description: string;
  /** One requirement per line. */
  posting_requirements: string;
  /** Monthly pay in pesos and the kind of job; null when not given. */
  posting_salary_min: number | null;
  posting_salary_max: number | null;
  posting_employment_type: string | null;
  posting_work_setup: string | null;
  submitted_at: string;
  status: ApplicantStatus;
  /** True while there's an offer waiting for the applicant's answer. */
  can_respond: boolean;
  /** The next interview that isn't cancelled or over; null when none. */
  next_interview: ApplicantInterview | null;
  /** When they accepted or declined the offer; null until then. */
  offer_responded_at: string | null;
  /**
   * False when the resume upload after applying didn't finish, so the card
   * offers to add it. Missing from older API versions: treat as true.
   */
  has_resume?: boolean;
};

/** The applicant's answer to an offer. */
export enum OfferResponse {
  ACCEPTED = 'accepted',
  DECLINED = 'declined',
}

/** Response body of POST /api/applications/:id/offer/accept|decline. */
export type OfferResponseResult = {
  message: string;
  application: MyApplication;
};
