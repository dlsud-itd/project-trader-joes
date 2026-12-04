import type { KanbanStage } from '../database/schema.js';

/**
 * How each pipeline stage is worded for the applicant. Internal stages like
 * Screening are not shown as they are. Keep these the same as the labels on
 * the applicant's My Applications page.
 */
export const APPLICANT_STATUS_LABELS: Record<KanbanStage, string> = {
  Applied: 'Submitted',
  Screening: 'Under review',
  Interview: 'Interview',
  Offer: 'Offer',
  Hired: 'Offer accepted',
  Declined: 'Offer declined',
  Rejected: 'Closed',
};

/** Shown once the applicant has accepted their offer. */
export const OFFER_ACCEPTED_LABEL = APPLICANT_STATUS_LABELS.Hired;

/** The status the applicant sees for their application's stage. */
export function applicantStatus(stage: KanbanStage): string {
  return APPLICANT_STATUS_LABELS[stage];
}

/**
 * Moving an application to one of these stages emails the applicant.
 * Hired and Declined aren't here: those are the applicant's own answer,
 * which sends its own email.
 */
export const NOTIFIED_STAGES: readonly KanbanStage[] = [
  'Interview',
  'Offer',
  'Rejected',
];

export function isNotifiedStage(stage: KanbanStage): boolean {
  return NOTIFIED_STAGES.includes(stage);
}
