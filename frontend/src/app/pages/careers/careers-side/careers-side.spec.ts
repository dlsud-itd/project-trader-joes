import { ApplicantStatus, MyApplication } from '../../../core/applications';
import { InterviewMode } from '../../../core/interviews';
import { byRelevance } from './careers-side';

const app = (
  id: number,
  status: ApplicantStatus,
  extra: Partial<MyApplication> = {},
): MyApplication => ({
  id,
  job_posting_id: id,
  posting_title: `Role ${id}`,
  posting_department: 'IT',
  posting_location: 'Makati',
  posting_description: '',
  posting_requirements: '',
  posting_salary_min: null,
  posting_salary_max: null,
  posting_employment_type: null,
  posting_work_setup: null,
  submitted_at: `2026-11-${String(id).padStart(2, '0')}T00:00:00Z`,
  status,
  can_respond: false,
  offer_responded_at: null,
  next_interview: null,
  ...extra,
});

const interviewAt = (iso: string) => ({
  id: 1,
  scheduled_at: iso,
  duration_minutes: 60,
  mode: InterviewMode.ONLINE,
  location: null,
  meeting_url: 'https://meet.google.com/x',
  notes: null,
});

describe('Your applications order', () => {
  it('puts what needs them first and closed ones last', () => {
    const list = [
      app(1, ApplicantStatus.CLOSED),
      app(2, ApplicantStatus.OFFER_DECLINED),
      app(3, ApplicantStatus.UNDER_REVIEW),
      app(4, ApplicantStatus.INTERVIEW),
      app(5, ApplicantStatus.OFFER, { can_respond: true }),
      app(6, ApplicantStatus.INTERVIEW, {
        next_interview: interviewAt('2026-12-09T06:00:00Z'),
      }),
      app(7, ApplicantStatus.OFFER_ACCEPTED),
    ];
    expect([...list].sort(byRelevance).map((a) => a.id)).toEqual([
      5, 6, 4, 7, 3, 2, 1,
    ]);
  });

  it('shows the soonest interview first, then the newest application', () => {
    const later = app(1, ApplicantStatus.INTERVIEW, {
      next_interview: interviewAt('2026-12-20T06:00:00Z'),
    });
    const sooner = app(2, ApplicantStatus.INTERVIEW, {
      next_interview: interviewAt('2026-12-09T06:00:00Z'),
    });
    expect([later, sooner].sort(byRelevance)[0].id).toBe(2);
    const older = app(3, ApplicantStatus.UNDER_REVIEW);
    const newer = app(9, ApplicantStatus.UNDER_REVIEW);
    expect([older, newer].sort(byRelevance)[0].id).toBe(9);
  });
});
