/** Why staff rejected someone; picked from a short list so it can be counted. */
export const REJECT_REASONS = [
  'Missing required skills',
  'Not enough experience',
  'Salary expectations',
  'Did not pass the interview',
  'Did not show up',
  'No longer interested',
  'Position filled',
  'Other',
] as const;

export type RejectReason = (typeof REJECT_REASONS)[number];

/**
 * The activity detail for a move, e.g. "Reason: Position filled." The
 * reason is kept in the detail (no extra column), and REASON_PATTERN reads
 * it back for the dashboard. How the email went is added after it is sent.
 */
export function moveDetail(reason: RejectReason | null): string | null {
  return reason ? `Reason: ${reason}.` : null;
}

/** Postgres regex that captures the reason from a move's detail. */
export const REASON_PATTERN = String.raw`^Reason: ([^.]+)\.`;
