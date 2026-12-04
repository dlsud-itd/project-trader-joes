import { InterviewMode } from './interviews.models';
import {
  fromInterviewIso,
  interviewSummary,
  todayInManila,
  toInterviewIso,
} from './interview-time';

describe('interview time (PH time)', () => {
  it('turns the form fields into UTC and back', () => {
    const iso = toInterviewIso('2026-12-09', '14:00');
    expect(iso).toBe('2026-12-09T06:00:00.000Z');
    expect(fromInterviewIso(iso)).toEqual({
      date: '2026-12-09',
      time: '14:00',
    });
  });

  it('reads like "Wed, Dec 9 · 2:00 PM · Online"', () => {
    expect(
      interviewSummary({
        scheduled_at: '2026-12-09T06:00:00.000Z',
        mode: InterviewMode.ONLINE,
      }),
    ).toBe('Wed, Dec 9 · 2:00 PM · Online');
  });

  it('knows the date in Manila, even late in the UTC day', () => {
    // 11 PM UTC on Dec 3 is already Dec 4 in Manila.
    expect(todayInManila(new Date('2026-12-03T23:00:00Z'))).toBe('2026-12-04');
  });
});
