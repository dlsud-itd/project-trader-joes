import type { KanbanStage } from '../database/schema.js';

/** How long we keep an application after we said no (privacy notice). */
export const KEEP_MONTHS = 12;

/** Final "no" stages. Hired (Offer) applications are kept. */
export const ENDED_STAGES: KanbanStage[] = ['Rejected', 'Declined'];

/** How often the job runs, and how long after start-up it first runs. */
export const RUN_EVERY_MS = 24 * 60 * 60 * 1000;
export const FIRST_RUN_AFTER_MS = 5 * 60 * 1000;

/** The same moment `months` calendar months before `now` (UTC). */
export function monthsBefore(now: Date, months: number): Date {
  const d = new Date(now);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  // Feb 29 → Feb 28, Mar 31 → end of the shorter month, and so on.
  const lastDay = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/** Off only when DELETE_OLD_APPLICATIONS is "false" (e.g. in e2e tests). */
export function isRetentionOn(value: string | undefined): boolean {
  return value?.trim().toLowerCase() !== 'false';
}
