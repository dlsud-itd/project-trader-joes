import { ApplicantStatus } from './applications.models';

/** The steps an applicant sees, in order. */
export const APPLICANT_STEPS: readonly ApplicantStatus[] = [
  ApplicantStatus.SUBMITTED,
  ApplicantStatus.UNDER_REVIEW,
  ApplicantStatus.INTERVIEW,
  ApplicantStatus.OFFER,
];

/** Colour of a status badge: the .tf-app-status--… modifier. */
export type StatusTone = 'submitted' | 'progress' | 'offer' | 'closed';

const TONES: Record<ApplicantStatus, StatusTone> = {
  [ApplicantStatus.SUBMITTED]: 'submitted',
  [ApplicantStatus.UNDER_REVIEW]: 'progress',
  [ApplicantStatus.INTERVIEW]: 'progress',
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
