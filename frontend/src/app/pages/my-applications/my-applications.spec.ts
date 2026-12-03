import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApplicantStatus, MyApplication } from '../../core/applications';
import { User, UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { MyApplications } from './my-applications';

const MINE_URL = `${environment.apiUrl}/applications/mine`;

const user: User = {
  id: 3,
  email: 'paula@example.com',
  first_name: 'Paula',
  last_name: 'Ng',
  role: UserRole.APPLICANT,
  created_at: '2026-11-01T00:00:00Z',
};

const application = (overrides: Partial<MyApplication>): MyApplication => ({
  id: 101,
  job_posting_id: 7,
  posting_title: 'Software Developer',
  posting_department: 'IT',
  submitted_at: '2026-10-21T12:00:00Z',
  status: ApplicantStatus.UNDER_REVIEW,
  ...overrides,
});

describe('My Applications page', () => {
  let fixture: ComponentFixture<MyApplications>;
  let http: HttpTestingController;

  const text = () => fixture.nativeElement.textContent as string;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const reply = async (list: MyApplication[] | 'error') => {
    const req = http.expectOne(MINE_URL);
    if (list === 'error') {
      req.flush(
        { error: 'Unable to load applications.' },
        { status: 500, statusText: 'Error' },
      );
    } else {
      req.flush(list);
    }
    await settle();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MyApplications],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal(user) } },
      ],
    });
    fixture = TestBed.createComponent(MyApplications);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const columnTitles = () =>
    fixture.debugElement
      .queryAll(By.css('.column__head'))
      .map((h) => h.nativeElement.textContent.replace(/\s+/g, ' ').trim());
  const column = (title: string) =>
    fixture.debugElement
      .queryAll(By.css('.column'))
      .find((c) =>
        c.nativeElement
          .querySelector('.column__head')
          .textContent.includes(title),
      )?.nativeElement as HTMLElement;
  const tab = (label: string) =>
    fixture.debugElement
      .queryAll(By.css('.tabs button'))
      .find((b) => b.nativeElement.textContent.trim().startsWith(label))
      ?.nativeElement as HTMLButtonElement;

  const MINE = [
    application({}),
    application({
      id: 102,
      job_posting_id: 8,
      posting_title: 'HR Associate',
      posting_department: 'Human Resources',
      status: ApplicantStatus.OFFER,
    }),
    application({
      id: 103,
      job_posting_id: 9,
      posting_title: 'QA Tester',
      status: ApplicantStatus.INTERVIEW,
    }),
    application({
      id: 104,
      job_posting_id: 10,
      posting_title: 'Data Analyst',
      status: ApplicantStatus.CLOSED,
    }),
  ];

  it('shows active applications in a column per status', async () => {
    await reply(MINE);
    expect(columnTitles()).toEqual([
      'Offers · 1',
      'Interviews · 1',
      'Under review · 1',
      'Waiting for review · 0',
    ]);
    expect(tab('Active').textContent).toContain('3');
    expect(tab('Closed').textContent).toContain('1');
    expect(tab('All').textContent).toContain('4');
    expect(text()).not.toContain('Data Analyst');
  });

  it('opens the role from each card, with the date and department', async () => {
    await reply(MINE);
    const card = column('Under review').querySelector(
      'a.card',
    ) as HTMLAnchorElement;
    expect(card.getAttribute('href')).toBe('/careers/7?from=applications');
    expect(card.textContent).toContain('Software Developer');
    expect(card.textContent).toContain('Applied Oct 21, 2026 · IT');
    // The status is written out, not shown by colour alone.
    const badge = card.querySelector('.tf-app-status') as HTMLElement;
    expect(badge.textContent?.trim()).toBe('Under review');
    expect(badge.classList).toContain('tf-app-status--review');
  });

  it('reminds them to check their email for offers and interviews', async () => {
    await reply(MINE);
    expect(column('Offers').textContent).toContain(
      'Check your email for the offer',
    );
    expect(column('Interviews').textContent).toContain(
      'Check your email for the schedule',
    );
  });

  it('switches to closed applications', async () => {
    await reply(MINE);
    tab('Closed').click();
    fixture.detectChanges();
    expect(columnTitles()).toEqual(['Offers declined · 0', 'Not selected · 1']);
    expect(column('Not selected').textContent).toContain('Data Analyst');
  });

  it('searches by role or department', async () => {
    await reply(MINE);
    const input = fixture.debugElement.query(By.css('input[type=search]'))
      .nativeElement as HTMLInputElement;
    input.value = 'human';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(columnTitles()[0]).toBe('Offers · 1');
    expect(text()).not.toContain('QA Tester');
  });

  it('shows the empty state with a link to open roles', async () => {
    await reply([]);

    expect(text()).toContain('You haven’t applied yet');
    const link = fixture.debugElement.query(By.css('.empty a'))
      .nativeElement as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/careers');
  });

  it('shows the error and loads again on Try again', async () => {
    await reply('error');

    expect(text()).toContain('Unable to load applications.');
    fixture.debugElement
      .query(By.css('.tf-alert button'))
      .triggerEventHandler('click');
    await reply([application({})]);

    expect(text()).not.toContain('Unable to load applications.');
    expect(text()).toContain('Software Developer');
  });
});
