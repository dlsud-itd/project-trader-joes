import { InterviewMode } from './interviews.models';

/** Interviews are set and shown in Philippine time, where the team is. */
export const INTERVIEW_TIME_ZONE = 'Asia/Manila';
const MANILA_OFFSET = '+08:00';

const dayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: INTERVIEW_TIME_ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: INTERVIEW_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
});
const partsFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: INTERVIEW_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "Tue, Dec 9 · 2:00 PM", in PH time. */
export function interviewWhen(iso: string): string {
  const date = new Date(iso);
  return `${dayFormat.format(date)} · ${timeFormat.format(date)}`;
}

/** "Tue, Dec 9 · 2:00 PM · Online" or "… · In person". */
export function interviewSummary(interview: {
  scheduled_at: string;
  mode: InterviewMode;
}): string {
  const how = interview.mode === InterviewMode.ONLINE ? 'Online' : 'In person';
  return `${interviewWhen(interview.scheduled_at)} · ${how}`;
}

/** Date and time fields (PH time) to the ISO time the API wants. */
export function toInterviewIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00${MANILA_OFFSET}`).toISOString();
}

/** An ISO time back to the form's date and time fields, in PH time. */
export function fromInterviewIso(iso: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    partsFormat
      .formatToParts(new Date(iso))
      .map((p: Intl.DateTimeFormatPart) => [p.type, p.value]),
  );
  return {
    date: `${parts['year']}-${parts['month']}-${parts['day']}`,
    time: `${parts['hour']}:${parts['minute']}`,
  };
}

/** Today in PH time, for the date picker's minimum. */
export function todayInManila(now = new Date()): string {
  return fromInterviewIso(now.toISOString()).date;
}
