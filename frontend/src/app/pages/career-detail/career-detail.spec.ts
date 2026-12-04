import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { signal } from '@angular/core';
import { ApplicantStatus, MyApplication } from '../../core/applications';
import { UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { PublicJobPosting } from '../../core/careers';
import { JobPostingStatus } from '../../core/job-postings';
import { CareerDetail, jobSummary } from './career-detail';

const API = `${environment.apiUrl}/job-postings`;

const posting: PublicJobPosting = {
  id: 7,
  title: 'Software Developer',
  department: 'IT',
  location: 'Cavite',
  description: 'Develop and maintain software applications.',
  requirements: 'JavaScript\nSQL\nGit',
  salary_min: null,
  salary_max: null,
  employment_type: null,
  work_setup: null,
  status: JobPostingStatus.OPEN,
  created_at: '2026-10-23T00:00:00Z',
};

describe('Career detail page', () => {
  let fixture: ComponentFixture<CareerDetail>;
  let http: HttpTestingController;

  const text = () => fixture.nativeElement.textContent as string;

  async function render(
    respond: (req: ReturnType<HttpTestingController['expectOne']>) => void,
    { from, mine }: { from?: string; mine?: MyApplication[] } = {},
  ) {
    TestBed.configureTestingModule({
      imports: [CareerDetail],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            user: signal(null),
            hasRole: (role: UserRole) => !!mine && role === UserRole.APPLICANT,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(CareerDetail);
    fixture.componentRef.setInput('id', '7');
    if (from) fixture.componentRef.setInput('from', from);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    if (mine)
      http.expectOne(`${environment.apiUrl}/applications/mine`).flush(mine);
    respond(http.expectOne(`${API}/7`));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('shows the role, its requirements, and an Apply link', async () => {
    await render((req) => req.flush(posting));

    expect(text()).toContain('Software Developer');
    expect(text()).toContain('Develop and maintain software applications.');
    const reqs = fixture.debugElement
      .queryAll(By.css('.requirements li'))
      .map((el) => el.nativeElement.textContent.trim());
    expect(reqs).toEqual(['JavaScript', 'SQL', 'Git']);

    const apply = fixture.debugElement.query(By.css('.head__actions a'))
      .nativeElement as HTMLAnchorElement;
    expect(apply.getAttribute('href')).toBe('/careers/7/apply');
    // Signed out: the link leads to sign in first.
    expect(apply.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Sign in to apply →',
    );
  });

  const crumb = () =>
    fixture.debugElement.query(By.css('.crumbs a'))
      .nativeElement as HTMLAnchorElement;

  it('goes back to the open roles by default', async () => {
    await render((req) => req.flush(posting));
    expect(crumb().textContent?.trim()).toBe('Open roles');
    expect(crumb().getAttribute('href')).toBe('/careers');
  });

  it('goes back to My applications when opened from there', async () => {
    await render((req) => req.flush(posting), { from: 'applications' });
    expect(crumb().textContent?.trim()).toBe('My applications');
    expect(crumb().getAttribute('href')).toBe('/careers/applications');
  });

  it('shows where an application stands instead of Apply', async () => {
    await render((req) => req.flush(posting), {
      mine: [
        {
          id: 9,
          job_posting_id: 7,
          posting_title: 'Software Developer',
          posting_department: 'IT',
          posting_location: 'Manila',
          posting_description: 'About the role.',
          posting_requirements: 'Angular\nTypeScript',
          posting_salary_min: null,
          posting_salary_max: null,
          posting_employment_type: null,
          posting_work_setup: null,
          submitted_at: '2026-11-01T00:00:00Z',
          status: ApplicantStatus.INTERVIEW,
          can_respond: false,
          next_interview: null,
          offer_responded_at: null,
        },
      ],
    });
    expect(text()).toContain('Your application');
    expect(text()).toContain('Check your email for the schedule');
    expect(text()).not.toContain('Apply now');
    expect(text()).not.toContain('Track');
    const current = fixture.nativeElement.querySelector(
      '.progress [aria-current=step]',
    );
    expect(current?.textContent?.trim()).toBe('Interview');
  });

  it('says the role is unavailable when the API returns 404', async () => {
    await render((req) =>
      req.flush(
        { error: 'Job posting not found.' },
        { status: 404, statusText: 'Not Found' },
      ),
    );
    expect(text()).toContain('This role is no longer available');
    expect(fixture.debugElement.query(By.css('.apply'))).toBeNull();
  });

  it('treats a closed posting (seen by staff) as unavailable', async () => {
    await render((req) =>
      req.flush({ ...posting, status: JobPostingStatus.CLOSED }),
    );
    expect(text()).toContain('This role is no longer available');
  });
});

describe('jobSummary', () => {
  it('says the role and place, then the start of the description', () => {
    expect(
      jobSummary({
        title: 'QA Analyst',
        location: 'Makati',
        description: 'Test  our apps.',
      }),
    ).toBe('QA Analyst in Makati. Test our apps.');
  });

  it('cuts long text to about 160 characters', () => {
    const summary = jobSummary({
      title: 'QA Analyst',
      location: 'Makati',
      description: 'word '.repeat(100),
    });
    expect(summary.length).toBeLessThanOrEqual(160);
    expect(summary.endsWith('…')).toBe(true);
  });
});
