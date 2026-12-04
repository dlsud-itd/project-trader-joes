import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { User, UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { fullName, JobAssignmentWithUser } from '../../core/job-assignments';
import { JobPosting, JobPostingStatus } from '../../core/job-postings';
import { Postings } from './postings';

const POSTINGS_API = `${environment.apiUrl}/job-postings`;
const ASSIGNMENTS_API = `${environment.apiUrl}/job-assignments`;
const USERS_API = `${environment.apiUrl}/users`;

const staff = (
  id: number,
  first_name: string,
  last_name: string,
  role: UserRole,
): User => ({
  id,
  first_name,
  last_name,
  role,
  email: `${first_name.toLowerCase()}@talentflow.dev`,
  created_at: '2026-10-16T00:00:00Z',
});

const REY = staff(5, 'Rey', 'Cruz', UserRole.RECRUITER);
const ANA = staff(6, 'Ana', 'Lim', UserRole.RECRUITER);
const MARIA = staff(1, 'Maria', 'Santos', UserRole.MANAGER);

const POSTING: JobPosting = {
  id: 1,
  title: 'QA Analyst',
  department: 'IT',
  location: 'Cavite',
  description: 'Test the TalentFlow apps.',
  requirements: 'Testing',
  salary_min: null,
  salary_max: null,
  employment_type: null,
  work_setup: null,
  status: JobPostingStatus.OPEN,
  created_by: MARIA.id,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  author: { id: MARIA.id, first_name: 'Maria', last_name: 'Santos' },
};

const assigned = (id: number, user: User): JobAssignmentWithUser => ({
  id,
  job_posting_id: POSTING.id,
  user_id: user.id,
  assigned_at: '2026-11-14T00:00:00Z',
  user: {
    id: user.id,
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
  },
});

describe('Postings page: recruiter assignments', () => {
  let fixture: ComponentFixture<Postings>;
  let http: HttpTestingController;

  const el = () => fixture.nativeElement as HTMLElement;
  const people = (): (string | undefined)[] =>
    Array.from(el().querySelectorAll('.person')).map((p: Element) =>
      p.firstChild?.textContent?.trim(),
    );
  const assignButton = (): HTMLButtonElement | null =>
    el().querySelector<HTMLButtonElement>('.team__assign');
  const rows = (): HTMLLabelElement[] =>
    Array.from(el().querySelectorAll<HTMLLabelElement>('.pick__row'));
  const box = (user: User): HTMLInputElement =>
    rows()
      .find((r) => r.textContent?.includes(fullName(user)))
      ?.querySelector('input') as HTMLInputElement;
  const saveButton = (): HTMLButtonElement =>
    el().querySelector<HTMLButtonElement>('.pick__save') as HTMLButtonElement;
  const removeButton = (name: string): HTMLButtonElement =>
    el().querySelector<HTMLButtonElement>(
      `.person__remove[aria-label="Remove ${name} from QA Analyst"]`,
    ) as HTMLButtonElement;

  async function render(
    user: User,
    assignments: JobAssignmentWithUser[],
  ): Promise<void> {
    const isManager = user.role === UserRole.MANAGER;
    TestBed.configureTestingModule({
      imports: [Postings],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { hasRole: () => isManager, user: () => user },
        },
      ],
    });
    fixture = TestBed.createComponent(Postings);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(POSTINGS_API).flush([POSTING]);
    http.expectOne(ASSIGNMENTS_API).flush(assignments);
    if (isManager) http.expectOne(USERS_API).flush([MARIA, REY, ANA]);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Opens the Assign dialog and ticks or unticks each given recruiter. */
  function tick(...users: User[]): void {
    assignButton()?.click();
    fixture.detectChanges();
    for (const user of users) {
      box(user).click();
      fixture.detectChanges();
    }
  }

  const assignedReply = (id: number, user: User) => ({
    message: 'User assigned to job posting successfully.',
    assignment: {
      id,
      job_posting_id: POSTING.id,
      user_id: user.id,
      assigned_at: '2026-11-14T03:00:00Z',
    },
  });

  beforeEach(() => {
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

  it('shows the recruiters assigned to each posting', async () => {
    await render(MARIA, [assigned(10, REY)]);
    expect(people()).toEqual(['Rey Cruz']);
  });

  it('says so when no one is assigned yet', async () => {
    await render(MARIA, []);
    expect(el().querySelector('.team__none')?.textContent).toContain(
      'None yet',
    );
  });

  it('lists every recruiter in the dialog, ticking the assigned ones', async () => {
    await render(MARIA, [assigned(10, REY)]);
    tick();
    expect(
      rows().map((r) => r.querySelector('.pick__name')?.textContent),
    ).toEqual(['Rey Cruz', 'Ana Lim']);
    expect(box(REY).checked).toBe(true);
    expect(box(ANA).checked).toBe(false);
    // Nothing changed yet.
    expect(saveButton().disabled).toBe(true);
  });

  it('assigns several recruiters in one save', async () => {
    await render(MARIA, []);
    tick(REY, ANA);
    expect(el().querySelector('.pick__count')?.textContent).toContain(
      '2 selected',
    );
    saveButton().click();
    fixture.detectChanges();

    const reqs = http.match(ASSIGNMENTS_API);
    expect(reqs.map((r) => r.request.body)).toEqual([
      { job_posting_id: POSTING.id, user_id: REY.id },
      { job_posting_id: POSTING.id, user_id: ANA.id },
    ]);
    reqs[0].flush(assignedReply(11, REY));
    reqs[1].flush(assignedReply(12, ANA));
    fixture.detectChanges();

    expect(people()).toEqual(['Rey Cruz', 'Ana Lim']);
    expect(el().textContent).toContain(
      'Rey Cruz and Ana Lim were assigned to “QA Analyst”.',
    );
  });

  it('adds and removes in the same save', async () => {
    await render(MARIA, [assigned(10, REY)]);
    tick(REY, ANA);
    saveButton().click();
    fixture.detectChanges();

    http
      .expectOne({ method: 'POST', url: ASSIGNMENTS_API })
      .flush(assignedReply(12, ANA));
    http
      .expectOne({ method: 'DELETE', url: `${ASSIGNMENTS_API}/10` })
      .flush({ message: 'User removed from job posting.' });
    fixture.detectChanges();

    expect(people()).toEqual(['Ana Lim']);
    expect(el().textContent).toContain(
      'Recruiters for “QA Analyst” were updated.',
    );
  });

  it('shows the reason and reloads when saving fails', async () => {
    await render(MARIA, []);
    tick(REY);
    saveButton().click();
    fixture.detectChanges();

    http
      .expectOne({ method: 'POST', url: ASSIGNMENTS_API })
      .flush(
        { error: 'User is already assigned to this job posting.' },
        { status: 409, statusText: 'Conflict' },
      );
    http.expectOne({ method: 'GET', url: ASSIGNMENTS_API }).flush([]);
    fixture.detectChanges();

    expect(people()).toEqual([]);
    expect(el().querySelector('.tf-alert--error')?.textContent).toContain(
      'User is already assigned to this job posting.',
    );
  });

  it('removes a recruiter from the posting', async () => {
    await render(MARIA, [assigned(10, REY)]);
    removeButton('Rey Cruz').click();
    fixture.detectChanges();

    const req = http.expectOne(`${ASSIGNMENTS_API}/10`);
    expect(req.request.method).toBe('DELETE');
    req.flush({ message: 'User removed from job posting.' });
    fixture.detectChanges();

    expect(people()).toEqual([]);
    expect(el().textContent).toContain(
      'Rey Cruz was removed from “QA Analyst”.',
    );
  });

  it('shows recruiters their own assignment, read-only', async () => {
    await render(REY, [assigned(10, REY), assigned(11, ANA)]);
    expect(people()).toEqual(['Rey Cruz', 'Ana Lim']);
    expect(el().querySelector('.person.is-you')?.textContent).toContain('You');
    expect(assignButton()).toBeNull();
    expect(el().querySelector('.person__remove')).toBeNull();
  });
});
