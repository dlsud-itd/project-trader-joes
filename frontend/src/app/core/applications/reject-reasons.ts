/** Why staff rejected someone. Matches the API's list. Team-only. */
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
