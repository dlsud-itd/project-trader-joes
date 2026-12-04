import { ApplicationRow, KanbanStage } from './applications.models';

/** After this many days in one open stage, an applicant counts as waiting. */
export const STUCK_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

const OPEN_STAGES: readonly KanbanStage[] = [
  KanbanStage.APPLIED,
  KanbanStage.SCREENING,
  KanbanStage.INTERVIEW,
  KanbanStage.OFFER,
];

type WaitRow = Pick<
  ApplicationRow,
  'kanban_stage' | 'offer_response' | 'submitted_at' | 'stage_since'
>;

/**
 * Whole days in the current stage when that's STUCK_DAYS or more and
 * they're still in the running (an answered offer doesn't count); else null.
 */
export function waitingDays(
  row: WaitRow,
  now: Date = new Date(),
): number | null {
  if (!OPEN_STAGES.includes(row.kanban_stage)) return null;
  if (row.kanban_stage === KanbanStage.OFFER && row.offer_response) return null;
  const since = Date.parse(row.stage_since ?? row.submitted_at);
  const days = Math.floor((now.getTime() - since) / DAY_MS);
  return days >= STUCK_DAYS ? days : null;
}

/** Whole days from `iso` to now; 0 for today or a bad date. */
export function daysSince(iso: string, now: Date = new Date()): number {
  const days = Math.floor((now.getTime() - Date.parse(iso)) / DAY_MS);
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/** "no answer yet", "no answer for 1 day", "no answer for 5 days". */
export function noAnswerFor(iso: string, now: Date = new Date()): string {
  const days = daysSince(iso, now);
  if (days === 0) return 'no answer yet';
  return `no answer for ${days === 1 ? '1 day' : `${days} days`}`;
}

/**
 * "Waiting for their answer · 5 days" for an offer the applicant hasn't
 * answered, so the team knows to follow up; null otherwise.
 */
export function unansweredOffer(
  row: WaitRow,
  now: Date = new Date(),
): string | null {
  if (row.kanban_stage !== KanbanStage.OFFER || row.offer_response) return null;
  const days = daysSince(row.stage_since ?? row.submitted_at, now);
  const label = 'Waiting for their answer';
  if (days === 0) return label;
  return `${label} · ${days === 1 ? '1 day' : `${days} days`}`;
}
