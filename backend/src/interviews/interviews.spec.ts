import { BadRequestException } from '@nestjs/common';
import { interviewEmail } from '../notifications/email-templates.js';
import { calendarFile } from './interview-calendar.js';
import { formatInterviewTime } from './interview-time.js';
import {
  checkPlace,
  checkTime,
  INTERVIEW_MESSAGES,
  overlapMessage,
  overlaps,
} from './interviews.service.js';

// Tue, Dec 9, 2026, 2:00 PM in Manila.
const START = new Date('2026-12-09T06:00:00.000Z');
const NOW = new Date('2026-12-03T00:00:00.000Z').getTime();

describe('interview time', () => {
  it('reads in Philippine time, with the end time', () => {
    expect(formatInterviewTime(START, 60)).toBe(
      'Wed, Dec 9, 2026 · 2:00 PM – 3:00 PM (PH time)',
    );
  });

  it('only takes times in the future, within a year', () => {
    expect(checkTime(START.toISOString(), NOW)).toEqual(START);
    expect(() => checkTime('2026-12-01T00:00:00Z', NOW)).toThrow(
      INTERVIEW_MESSAGES.past,
    );
    expect(() => checkTime('2028-01-01T00:00:00Z', NOW)).toThrow(
      INTERVIEW_MESSAGES.tooFar,
    );
  });
});

describe('interview place', () => {
  it('needs an address in person and a link online', () => {
    expect(() =>
      checkPlace({ mode: 'in_person', location: ' ', meeting_url: null }),
    ).toThrow(BadRequestException);
    expect(() =>
      checkPlace({ mode: 'online', location: 'Makati', meeting_url: null }),
    ).toThrow(INTERVIEW_MESSAGES.needsLink);
  });

  it('drops the detail the other mode would use', () => {
    expect(
      checkPlace({
        mode: 'online',
        location: 'Makati',
        meeting_url: 'https://meet.google.com/abc',
      }),
    ).toEqual({
      mode: 'online',
      location: null,
      meeting_url: 'https://meet.google.com/abc',
    });
  });
});

describe('calendar file', () => {
  const event = {
    uid: 'interview-7@talentflow',
    sequence: 2,
    start: START,
    minutes: 45,
    title: 'Interview: QA Analyst',
    description: 'Bring an ID, please; thanks',
    location: '5F, Tower One',
  };

  it('describes the event in UTC with escaped text', () => {
    const ics = calendarFile(event, new Date('2026-12-03T00:00:00Z'));
    expect(ics).toContain('DTSTART:20261209T060000Z');
    expect(ics).toContain('DTEND:20261209T064500Z');
    expect(ics).toContain('SEQUENCE:2');
    expect(ics).toContain('LOCATION:5F\\, Tower One');
    expect(ics).toContain('DESCRIPTION:Bring an ID\\, please\\; thanks');
    expect(ics).toContain('STATUS:CONFIRMED');
    expect(ics.endsWith('\r\n')).toBe(true);
  });

  it('marks a cancelled interview so calendars remove it', () => {
    const ics = calendarFile({ ...event, isCancelled: true });
    expect(ics).toContain('METHOD:CANCEL');
    expect(ics).toContain('STATUS:CANCELLED');
  });
});

describe('interview email', () => {
  const details = {
    fullName: 'Juan Dela Cruz',
    postingTitle: 'QA Analyst',
    when: 'Wed, Dec 9, 2026 · 2:00 PM – 3:00 PM (PH time)',
    mode: 'online' as const,
    location: null,
    meetingUrl: 'https://meet.google.com/abc',
    notes: 'Have your portfolio ready.',
  };

  it('gives the time, the link, and the notes', () => {
    const email = interviewEmail(details, 'scheduled');
    expect(email.subject).toBe('Interview scheduled: QA Analyst');
    expect(email.text).toContain(`When: ${details.when}`);
    expect(email.text).toContain('Notes: Have your portfolio ready.');
    expect(email.html).toContain('href="https://meet.google.com/abc"');
  });

  it('says when it moved or was cancelled', () => {
    expect(interviewEmail(details, 'rescheduled').subject).toBe(
      'Interview moved: QA Analyst',
    );
    const cancelled = interviewEmail(details, 'cancelled');
    expect(cancelled.subject).toBe('Interview cancelled: QA Analyst');
    expect(cancelled.text).not.toContain('Notes:');
  });
});

describe('overlapping interviews', () => {
  const at = (minutesAfterStart: number) =>
    new Date(START.getTime() + minutesAfterStart * 60_000);

  it('catches any shared minute, but allows back to back', () => {
    expect(overlaps(START, 60, at(30), 60)).toBe(true);
    expect(overlaps(at(30), 60, START, 60)).toBe(true);
    expect(overlaps(START, 120, at(30), 15)).toBe(true);
    expect(overlaps(START, 60, at(60), 60)).toBe(false);
    expect(overlaps(at(60), 60, START, 60)).toBe(false);
  });

  it('says whose interview it clashes with, and when', () => {
    const clash = {
      scheduled_at: START,
      duration_minutes: 60,
      full_name: 'Ana Cruz',
    };
    expect(overlapMessage(clash, false)).toBe(
      'You already have an interview with Ana Cruz then: Wed, Dec 9, 2026 · 2:00 PM – 3:00 PM (PH time).',
    );
    expect(overlapMessage(clash, true)).toContain(
      'This applicant already has an interview then',
    );
  });
});
