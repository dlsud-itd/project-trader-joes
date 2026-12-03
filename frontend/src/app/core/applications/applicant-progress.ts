import { ApplicantStatus } from './applications.models';

/** The steps an applicant sees, in order. */
export const APPLICANT_STEPS: readonly ApplicantStatus[] = [
  ApplicantStatus.SUBMITTED,
  ApplicantStatus.UNDER_REVIEW,
  ApplicantStatus.INTERVIEW,
  ApplicantStatus.OFFER,
];

/** Colour of a status badge: the .tf-app-status--… modifier. */
export type StatusTone =
  'submitted' | 'review' | 'interview' | 'offer' | 'closed';

const TONES: Record<ApplicantStatus, StatusTone> = {
  [ApplicantStatus.SUBMITTED]: 'submitted',
  [ApplicantStatus.UNDER_REVIEW]: 'review',
  [ApplicantStatus.INTERVIEW]: 'interview',
  [ApplicantStatus.OFFER]: 'offer',
  [ApplicantStatus.OFFER_DECLINED]: 'closed',
  [ApplicantStatus.CLOSED]: 'closed',
};

export function statusTone(status: ApplicantStatus): StatusTone {
  return TONES[status];
}

/** How far along the steps it is; -1 once it's closed or declined. */
export function statusStep(status: ApplicantStatus): number {
  return APPLICANT_STEPS.indexOf(status);
}

/** One column on the applicant's My applications board. */
export type ApplicantColumn = {
  status: ApplicantStatus;
  title: string;
  /** A reminder on each card, when there's something to do. */
  note?: string;
};

/** Still moving, the furthest along first. */
export const ACTIVE_COLUMNS: readonly ApplicantColumn[] = [
  {
    status: ApplicantStatus.OFFER,
    title: 'Offers',
    note: 'Check your email for the offer',
  },
  {
    status: ApplicantStatus.INTERVIEW,
    title: 'Interviews',
    note: 'Check your email for the schedule',
  },
  { status: ApplicantStatus.UNDER_REVIEW, title: 'Under review' },
  { status: ApplicantStatus.SUBMITTED, title: 'Waiting for review' },
];

/** No longer moving. */
export const CLOSED_COLUMNS: readonly ApplicantColumn[] = [
  { status: ApplicantStatus.OFFER_DECLINED, title: 'Offers declined' },
  { status: ApplicantStatus.CLOSED, title: 'Not selected' },
];
