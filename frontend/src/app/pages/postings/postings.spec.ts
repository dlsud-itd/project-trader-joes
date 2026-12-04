import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { JobPosting, JobPostingStatus } from '../../core/job-postings';
import { Postings } from './postings';

const API = `${environment.apiUrl}/job-postings`;
const ASSIGNMENTS_API = `${environment.apiUrl}/job-assignments`;
const USERS_API = `${environment.apiUrl}/users`;

const posting = (overrides: Partial<JobPosting>): JobPosting => ({
  id: 1,
  title: 'Software Developer',
  department: 'IT',
  location: 'Cavite',
  description: 'Develop and maintain software applications.',
  requirements: 'JavaScript\nSQL\nGit\nDocker\nAngular\nNestJS',
  salary_min: null,
  salary_max: null,
  employment_type: null,
  work_setup: null,
  status: JobPostingStatus.OPEN,
  created_by: 1,
  created_at: '2026-10-23T00:00:00Z',
  updated_at: '2026-10-23T00:00:00Z',
  author: { id: 1, first_name: 'Maria', last_name: 'Santos' },
  ...overrides,
});

describe('Postings page', () => {
  let fixture: ComponentFixture<Postings>;
  let http: HttpTestingController;
  let isManager = true;

  const text = () => fixture.nativeElement.textContent as string;
  const titles = () =>
    fixture.debugElement
      .queryAll(By.css('.item__title h2'))
      .map((el) => el.nativeElement.textContent.trim());

  async function render(list: JobPosting[]) {
    TestBed.configureTestingModule({
      imports: [Postings],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { hasRole: () => isManager, user: () => null },
        },
      ],
    });
    fixture = TestBed.createComponent(Postings);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(API).flush(list);
    // Recruiter assignments load beside the postings; none here.
    http.expectOne(ASSIGNMENTS_API).flush([]);
    if (isManager) http.expectOne(USERS_API).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    isManager = true;
    HTMLDialogElement.prototype.showModal ??= function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });

  afterEach(() => http.verify());

  it('lists postings with status counts, without requirements', async () => {
    await render([
      posting({}),
      posting({
        id: 2,
        title: 'HR Associate',
        status: JobPostingStatus.CLOSED,
      }),
    ]);
    expect(titles()).toEqual(['Software Developer', 'HR Associate']);
    // Requirements only show in the details popup.
    expect(text()).not.toContain('Docker');
    const counts = fixture.debugElement
      .queryAll(By.css('.tabs__count'))
      .map((el) => el.nativeElement.textContent.trim());
    expect(counts).toEqual(['2', '1', '1']);
  });

  it('shows nine postings a page, back to page 1 on search', async () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      posting({ id: i + 1, title: `Role ${i + 1}` }),
    );
    await render(many);
    expect(titles()).toHaveLength(9);
    expect(text()).toContain('Showing 1–9 of 12');

    const next = fixture.debugElement
      .queryAll(By.css('.pager__step'))
      .map((el) => el.nativeElement as HTMLButtonElement)
      .find((b) => b.textContent?.includes('Next'));
    next?.click();
    fixture.detectChanges();
    expect(titles()).toEqual(['Role 10', 'Role 11', 'Role 12']);

    const search = fixture.debugElement.query(By.css('input[type=search]'))
      .nativeElement as HTMLInputElement;
    search.value = 'Role 1';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    // Role 1, Role 10, Role 11, Role 12, from the first page again.
    expect(titles()).toEqual(['Role 1', 'Role 10', 'Role 11', 'Role 12']);
  });

  it('opens the full description and requirements in a popup', async () => {
    await render([posting({})]);
    fixture.debugElement.query(By.css('.details-btn')).nativeElement.click();
    fixture.detectChanges();

    const popup = fixture.debugElement.query(By.css('dialog.details'))
      .nativeElement as HTMLDialogElement;
    expect(popup.textContent).toContain('Develop and maintain software');
    const reqs = popup.querySelectorAll('.details__reqs li');
    expect(reqs).toHaveLength(6);
    expect(reqs[3].textContent?.trim()).toBe('Docker');

    const close = Array.from(popup.querySelectorAll('button')).find(
      (b: HTMLButtonElement) => b.textContent?.trim() === 'Close',
    );
    close?.click();
    fixture.detectChanges();
    expect(popup.querySelector('.details__reqs')).toBeNull();
  });

  it('keeps the title, filters, and search in the sticky header', async () => {
    await render([posting({})]);
    const sticky = fixture.debugElement.query(By.css('.tf-sticky'));
    expect(sticky.query(By.css('h1'))).not.toBeNull();
    expect(sticky.query(By.css('.tabs'))).not.toBeNull();
    expect(sticky.query(By.css('input[type=search]'))).not.toBeNull();
  });

  it('filters by status', async () => {
    await render([
      posting({}),
      posting({
        id: 2,
        title: 'HR Associate',
        status: JobPostingStatus.CLOSED,
      }),
    ]);
    fixture.debugElement
      .queryAll(By.css('.tabs button'))[2]
      .nativeElement.click();
    fixture.detectChanges();
    expect(titles()).toEqual(['HR Associate']);
  });

  it('asks before closing, then updates the posting', async () => {
    await render([posting({})]);
    fixture.debugElement.query(By.css('.tf-switch')).nativeElement.click();
    fixture.detectChanges();
    expect(text()).toContain('Close “Software Developer”?');

    fixture.debugElement.query(By.css('.confirm__close')).nativeElement.click();
    const req = http.expectOne(`${API}/1/status`);
    expect(req.request.body).toEqual({ status: JobPostingStatus.CLOSED });
    req.flush({
      message: 'ok',
      job_posting: posting({ status: JobPostingStatus.CLOSED }),
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css('.tf-switch')).attributes[
        'aria-checked'
      ],
    ).toBe('false');
    expect(text()).toContain('no longer accepts applications');
  });

  it('can reject the applicants still waiting when closing', async () => {
    const APPS = `${environment.apiUrl}/applications`;
    await render([posting({ applicant_count: 3 })]);
    fixture.debugElement.query(By.css('.tf-switch')).nativeElement.click();
    fixture.detectChanges();
    http.expectOne(APPS).flush([
      { id: 11, job_posting_id: 1, kanban_stage: 'Screening' },
      { id: 12, job_posting_id: 1, kanban_stage: 'Interview' },
      { id: 13, job_posting_id: 1, kanban_stage: 'Offer' },
      { id: 14, job_posting_id: 2, kanban_stage: 'Applied' },
    ]);
    fixture.detectChanges();
    expect(text()).toContain('Also reject the 2 applicants still waiting');

    (
      fixture.debugElement.query(By.css('.confirm__reject input'))
        .nativeElement as HTMLInputElement
    ).click();
    fixture.detectChanges();
    const close = fixture.debugElement.query(By.css('.confirm__close'));
    expect(close.nativeElement.textContent).toContain('Close and reject');
    close.nativeElement.click();

    http.expectOne(`${API}/1/status`).flush({
      message: 'ok',
      job_posting: posting({ status: JobPostingStatus.CLOSED }),
    });
    const bulk = http.expectOne(`${APPS}/bulk-stage`);
    expect(bulk.request.body).toEqual({
      ids: [11, 12],
      kanban_stage: 'Rejected',
      reason: 'Position filled',
    });
    bulk.flush({
      message: 'ok',
      results: [
        { id: 11, ok: true, kanban_stage: 'Rejected' },
        { id: 12, ok: true, kanban_stage: 'Rejected' },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text()).toContain('2 applicants were told the position is filled.');
  });

  it('reopens without asking', async () => {
    await render([posting({ status: JobPostingStatus.CLOSED })]);
    fixture.debugElement.query(By.css('.tf-switch')).nativeElement.click();
    http.expectOne(`${API}/1/status`).flush({
      message: 'ok',
      job_posting: posting({ status: JobPostingStatus.OPEN }),
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(
      fixture.debugElement.query(By.css('.tf-switch')).attributes[
        'aria-checked'
      ],
    ).toBe('true');
  });

  it('asks before deleting, then removes the posting', async () => {
    await render([posting({}), posting({ id: 2, title: 'HR Associate' })]);
    fixture.debugElement.query(By.css('.item__delete')).nativeElement.click();
    fixture.detectChanges();
    expect(text()).toContain('Delete “Software Developer”?');

    fixture.debugElement
      .query(By.css('.confirm__delete'))
      .nativeElement.click();
    const req = http.expectOne(`${API}/1`);
    expect(req.request.method).toBe('DELETE');
    req.flush({ message: 'Job posting deleted.' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(titles()).toEqual(['HR Associate']);
    expect(text()).toContain('“Software Developer” was deleted.');
  });

  it('shows results in a corner toast that hides itself', async () => {
    await render([posting({}), posting({ id: 2, title: 'HR Associate' })]);
    vi.useFakeTimers();
    try {
      fixture.debugElement.query(By.css('.item__delete')).nativeElement.click();
      fixture.detectChanges();
      fixture.debugElement
        .query(By.css('.confirm__delete'))
        .nativeElement.click();
      http.expectOne(`${API}/1`).flush({ message: 'Job posting deleted.' });
      fixture.detectChanges();

      const toasts = () =>
        fixture.debugElement.query(By.css('.tf-toasts')).nativeElement
          .textContent as string;
      expect(toasts()).toContain('“Software Developer” was deleted.');

      vi.advanceTimersByTime(5000);
      fixture.detectChanges();
      expect(toasts()).not.toContain('was deleted');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the posting and explains when it has applicants', async () => {
    await render([posting({})]);
    fixture.debugElement.query(By.css('.item__delete')).nativeElement.click();
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('.confirm__delete'))
      .nativeElement.click();
    http.expectOne(`${API}/1`).flush(
      {
        error:
          'This posting has applicants, so it can’t be deleted. Close it instead.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(titles()).toEqual(['Software Developer']);
    expect(text()).toContain('Close it instead.');
  });

  it('shows the applicant count and only allows closing when there are applicants', async () => {
    await render([
      posting({ applicant_count: 3 }),
      posting({ id: 2, title: 'HR Associate', applicant_count: 0 }),
    ]);
    const counts = fixture.debugElement
      .queryAll(By.css('.item__count'))
      .map((el) => el.nativeElement.textContent.replace(/\s+/g, ' ').trim());
    expect(counts).toEqual(['3 applicants', '0 applicants']);

    const [busy, empty] = fixture.debugElement
      .queryAll(By.css('.item__delete'))
      .map((el) => el.nativeElement as HTMLButtonElement);
    expect(busy.disabled).toBe(true);
    expect(busy.title).toBe('Has applicants, so it can only be closed');
    expect(empty.disabled).toBe(false);
  });

  it('can cancel a delete', async () => {
    await render([posting({})]);
    fixture.debugElement.query(By.css('.item__delete')).nativeElement.click();
    fixture.detectChanges();
    fixture.debugElement
      .queryAll(By.css('dialog button'))
      .find((b) => b.nativeElement.textContent.includes('Keep posting'))!
      .nativeElement.click();
    fixture.detectChanges();
    http.expectNone(`${API}/1`);
    expect(titles()).toEqual(['Software Developer']);
  });

  it('hides management controls from recruiters', async () => {
    isManager = false;
    await render([posting({})]);
    expect(fixture.debugElement.query(By.css('.tf-switch'))).toBeNull();
    expect(fixture.debugElement.query(By.css('.item__delete'))).toBeNull();
    expect(text()).not.toContain('New posting');
  });
});
