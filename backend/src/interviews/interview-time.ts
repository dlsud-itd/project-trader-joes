/** Interviews are shown in Philippine time, where the team is. */
export const INTERVIEW_TIME_ZONE = 'Asia/Manila';
export const INTERVIEW_TIME_ZONE_LABEL = 'PH time';

const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: INTERVIEW_TIME_ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: INTERVIEW_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
});

/** "Tue, Dec 9, 2026 · 2:00 PM – 3:00 PM (PH time)". */
export function formatInterviewTime(start: Date, minutes: number): string {
  const end = new Date(start.getTime() + minutes * 60_000);
  return (
    `${dateFormat.format(start)} · ${timeFormat.format(start)} – ` +
    `${timeFormat.format(end)} (${INTERVIEW_TIME_ZONE_LABEL})`
  );
}
