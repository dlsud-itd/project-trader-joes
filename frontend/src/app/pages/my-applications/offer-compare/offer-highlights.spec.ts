import { ApplicantStatus, MyApplication } from '../../../core/applications';
import { offerHighlights, payMidpoint, yearsAsked } from './offer-highlights';

const NL = String.fromCharCode(10);

const offer = (overrides: Partial<MyApplication>): MyApplication => ({
  id: 1,
  job_posting_id: 1,
  posting_title: 'Backend Developer',
  posting_department: 'IT',
  posting_location: 'Makati',
  posting_description: 'Build APIs.',
  posting_requirements: '',
  posting_salary_min: null,
  posting_salary_max: null,
  posting_employment_type: 'Full-time',
  posting_work_setup: 'Hybrid',
  submitted_at: '2026-12-03T00:00:00Z',
  status: ApplicantStatus.OFFER,
  can_respond: true,
  next_interview: null,
  offer_responded_at: null,
  ...overrides,
});

describe('offerHighlights', () => {
  // The two offers from the screenshot this was built for.
  const BACKEND = offer({
    id: 1,
    posting_title: 'Backend Developer (Node.js)',
    posting_salary_min: 50000,
    posting_salary_max: 55000,
    posting_requirements: [
      '2+ years of experience with Node.js and TypeScript',
      'Experience with NestJS or Express',
    ].join(NL),
  });
  const FRONTEND = offer({
    id: 2,
    posting_title: 'Junior Frontend Developer',
    posting_salary_min: 45000,
    posting_salary_max: 48000,
    posting_requirements: [
      'At least 1 year of experience with Angular or React',
      'Uses Git for version control',
    ].join(NL),
  });

  it('weighs pay against experience asked for', () => {
    const h = offerHighlights([BACKEND, FRONTEND]);
    expect(h.get(1)).toEqual({
      pros: ['Higher pay (+₱6,000/mo)'],
      cons: ['More experience needed (2 yrs)'],
    });
    expect(h.get(2)).toEqual({
      pros: ['Less experience needed (1 yr)'],
      cons: ['Lower pay (−₱6,000/mo)'],
    });
  });

  it('leaves out what every offer shares', () => {
    // Both Full-time and Hybrid: neither is a pro or a con.
    const all = [...offerHighlights([BACKEND, FRONTEND]).values()].flatMap(
      (h) => [...h.pros, ...h.cons],
    );
    expect(all.join(' ')).not.toMatch(/Full-time|Hybrid/);
  });

  it('compares job type and work setup when they differ', () => {
    const h = offerHighlights([
      offer({ id: 1, posting_work_setup: 'Remote' }),
      offer({
        id: 2,
        posting_work_setup: 'On-site',
        posting_employment_type: 'Contract',
      }),
    ]);
    expect(h.get(1)?.pros).toEqual(['Full-time', 'Fully remote']);
    expect(h.get(2)?.cons).toEqual(
      expect.arrayContaining(['Contract only', 'On-site daily']),
    );
  });

  it('calls out a missing pay, and treats close pay as even', () => {
    const h = offerHighlights([
      offer({ id: 1, posting_salary_min: 30000, posting_salary_max: 30000 }),
      offer({ id: 2, posting_salary_min: 30500 }),
      offer({ id: 3 }),
    ]);
    expect(h.get(1)?.pros).toEqual([]);
    expect(h.get(2)?.pros).toEqual([]);
    expect(h.get(3)?.cons).toContain('Pay not listed');
  });

  it('has nothing to compare with a single offer', () => {
    expect(offerHighlights([BACKEND]).get(1)).toEqual({ pros: [], cons: [] });
  });
});

describe('payMidpoint and yearsAsked', () => {
  it('uses the middle of the range, or the end given', () => {
    expect(
      payMidpoint(
        offer({ posting_salary_min: 40000, posting_salary_max: 50000 }),
      ),
    ).toBe(45000);
    expect(payMidpoint(offer({ posting_salary_max: 50000 }))).toBe(50000);
    expect(payMidpoint(offer({}))).toBeNull();
  });

  it('reads years from the requirements, if any say', () => {
    expect(yearsAsked(offer({ posting_requirements: '3+ yrs of QA' }))).toBe(3);
    expect(yearsAsked(offer({ posting_requirements: 'Knows Git' }))).toBeNull();
  });
});
