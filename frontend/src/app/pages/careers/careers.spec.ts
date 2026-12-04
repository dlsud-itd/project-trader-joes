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
import { Careers, CHIPS_SHOWN } from './careers';

const API = `${environment.apiUrl}/job-postings`;

const posting = (overrides: Partial<PublicJobPosting>): PublicJobPosting => ({
  id: 1,
  title: 'Software Developer',
  department: 'IT',
  location: 'Cavite',
  description: 'Develop and maintain software applications.',
  requirements: 'JavaScript\nSQL\nGit\nDocker\nAngular',
  salary_min: null,
  salary_max: null,
  employment_type: null,
  work_setup: null,
  status: JobPostingStatus.OPEN,
  created_at: '2026-10-23T00:00:00Z',
  ...overrides,
});

describe('Careers page', () => {
  let fixture: ComponentFixture<Careers>;
  let http: HttpTestingController;

  const text = () =>
    (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const titles = () =>
    fixture.debugElement
      .queryAll(By.css('.card h3'))
      .map((el) => el.nativeElement.textContent.trim());
  const chip = (label: string) =>
    fixture.debugElement
      .queryAll(By.css('.chips button'))
      .find((b) => b.nativeElement.textContent.trim().startsWith(label))
      ?.nativeElement as HTMLButtonElement;
  const click = (el: HTMLElement) => {
    el.click();
    fixture.detectChanges();
  };
  const search = (value: string) => {
    const input = fixture.debugElement.query(By.css('input[type=search]'))
      .nativeElement as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  async function render(
    list: PublicJobPosting[] | 'error',
    mine: MyApplication[] | null = null,
  ) {
    TestBed.configureTestingModule({
      imports: [Careers],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            user: signal(null),
            hasRole: (role: UserRole) =>
              mine !== null && role === UserRole.APPLICANT,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(Careers);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const req = http.expectOne((r) => r.url === API);
    // Always asks for open postings, even when staff are signed in.
    expect(req.request.params.get('status')).toBe('open');
    if (list === 'error') {
      req.flush(
        { error: 'Unable to retrieve job postings.' },
        { status: 500, statusText: 'Error' },
      );
    } else {
      req.flush(list);
    }
    if (mine) {
      http.expectOne(`${environment.apiUrl}/applications/mine`).flush(mine);
    }
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('lists open roles, each card linking to the role', async () => {
    await render([
      posting({}),
      posting({ id: 2, title: 'HR Associate', department: 'HR' }),
    ]);

    expect(titles()).toEqual(['Software Developer', 'HR Associate']);
    expect(text()).toContain('All roles · 2');
    const link = fixture.debugElement.query(By.css('a.card'))
      .nativeElement as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/careers/1');
  });

  it('shows two requirements and how many more there are', async () => {
    await render([posting({})]);
    const reqs = fixture.debugElement
      .queryAll(By.css('.reqs li'))
      .map((el) => el.nativeElement.textContent.trim());
    expect(reqs).toEqual(['JavaScript', 'SQL']);
    expect(text()).toContain('+3 more requirements');
  });

  it('counts IT and IT Department as one department', async () => {
    await render([
      posting({}),
      posting({ id: 2, title: 'QA Tester', department: 'IT Department' }),
      posting({ id: 3, title: 'HR Associate', department: 'HR' }),
    ]);
    const labels = fixture.debugElement
      .queryAll(By.css('.chips button'))
      .map((b) => b.nativeElement.textContent.replace(/\s+/g, ' ').trim());
    expect(labels).toEqual(['All 3', 'HR 1', 'IT 2']);

    click(chip('IT'));
    expect(titles()).toEqual(['Software Developer', 'QA Tester']);
    expect(text()).toContain('IT · 2');
  });

  it('shows the busiest five departments and puts the rest under More', async () => {
    // Seven departments; A and B have the most roles, G only one.
    const names = ['A', 'A', 'B', 'B', 'C', 'D', 'E', 'F', 'G'];
    await render(
      names.map((d, i) =>
        posting({ id: i + 1, title: `Role ${i + 1}`, department: `Dept ${d}` }),
      ),
    );
    const chips = () =>
      fixture.debugElement
        .queryAll(By.css('.chips button'))
        .map((b) => b.nativeElement.textContent.replace(/\s+/g, ' ').trim());
    expect(chips()).toHaveLength(1 + CHIPS_SHOWN); // All + five
    const menu = fixture.debugElement.query(By.css('.chips__more select'))
      .nativeElement as HTMLSelectElement;
    const options = Array.from(menu.options).map((o) => o.textContent?.trim());
    expect(options).toEqual(['More (2)', 'Dept F (1)', 'Dept G (1)']);

    // Picking from More filters and shows it as a chip.
    menu.value = 'dept g';
    menu.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(titles()).toEqual(['Role 9']);
    expect(chips()).toContain('Dept G 1');
    expect(menu.value).toBe('');
  });

  it('filters by search text and department, and All shows everything', async () => {
    await render([
      posting({}),
      posting({
        id: 2,
        title: 'HR Associate',
        department: 'HR',
        location: 'Manila',
      }),
      posting({ id: 3, title: 'QA Tester', location: 'Manila' }),
    ]);

    search('manila');
    expect(titles()).toEqual(['HR Associate', 'QA Tester']);

    click(chip('HR'));
    expect(titles()).toEqual(['HR Associate']);
    expect(chip('HR').getAttribute('aria-pressed')).toBe('true');

    click(chip('All'));
    expect(titles()).toEqual(['HR Associate', 'QA Tester']);
  });

  it('searches requirements too', async () => {
    await render([
      posting({}),
      posting({ id: 2, title: 'Designer', requirements: 'Figma' }),
    ]);
    search('figma');
    expect(titles()).toEqual(['Designer']);
  });

  it('sorts newest first, or by title', async () => {
    await render([
      posting({ id: 1, title: 'Older', created_at: '2026-10-01T00:00:00Z' }),
      posting({ id: 2, title: 'Newer', created_at: '2026-11-01T00:00:00Z' }),
    ]);
    expect(titles()).toEqual(['Newer', 'Older']);

    const sort = fixture.debugElement.query(By.css('.sort select'))
      .nativeElement as HTMLSelectElement;
    sort.value = 'title';
    sort.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(titles()).toEqual(['Newer', 'Older'].sort());
  });

  it('shows ten roles a page', async () => {
    await render(
      Array.from({ length: 12 }, (_, i) =>
        posting({ id: i + 1, title: `Role ${i + 1}` }),
      ),
    );
    expect(titles()).toHaveLength(10);
    expect(text()).toContain('Showing 1–10 of 12');
  });

  it('says when nothing matches and can clear the filters', async () => {
    await render([posting({})]);
    search('astronaut');
    expect(text()).toContain('No roles match.');

    click(fixture.debugElement.query(By.css('.empty .link')).nativeElement);
    expect(titles()).toEqual(['Software Developer']);
  });

  it("shows a signed-in applicant's applications beside the roles", async () => {
    await render(
      [posting({}), posting({ id: 2, title: 'HR Associate' })],
      [
        {
          id: 9,
          job_posting_id: 1,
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
    );
    expect(text()).toContain('Applied · Interview');
    expect(text()).toContain('1 sent · 1 at interview');
  });

  it('asks signed-out visitors to sign in to track applications', async () => {
    await render([posting({})]);
    expect(text()).toContain('Track your applications');
  });

  it('shows a friendly message when nothing is open', async () => {
    await render([]);
    expect(text()).toContain('No open roles right now');
  });

  it('shows the error and a retry button when loading fails', async () => {
    await render('error');
    expect(text()).toContain('Unable to retrieve job postings.');
    expect(text()).toContain('Try again');
  });
});
