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
import {
  ApplicantStatus,
  MyApplication,
  SEEN_STORAGE_PREFIX,
  updateKey,
} from '../../core/applications';
import { User, UserRole } from '../../core/auth/auth.models';
import { InterviewMode } from '../../core/interviews';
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
  posting_location: 'Manila',
  posting_description: 'About the role.',
  posting_requirements: 'Angular\nTypeScript',
  posting_salary_min: null,
  posting_salary_max: null,
  posting_employment_type: null,
  posting_work_setup: null,
  submitted_at: '2026-10-21T12:00:00Z',
  status: ApplicantStatus.UNDER_REVIEW,
  can_respond: false,
  next_interview: null,
  offer_responded_at: null,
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

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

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
      posting_location: 'Manila',
      posting_description: 'About the role.',
      posting_requirements: 'Angular\nTypeScript',
      posting_salary_min: null,
      posting_salary_max: null,
      posting_employment_type: null,
      posting_work_setup: null,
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

  it('tags what changed since the last visit, then counts it as seen', async () => {
    const before = application({ status: ApplicantStatus.SUBMITTED });
    localStorage.setItem(
      `${SEEN_STORAGE_PREFIX}${user.id}`,
      JSON.stringify({ 101: updateKey(before) }),
    );
    await reply([application({ status: ApplicantStatus.INTERVIEW })]);
    expect(
      fixture.nativeElement.querySelector('.tf-updated')?.textContent,
    ).toBe('Updated');
    const seen = JSON.parse(
      localStorage.getItem(`${SEEN_STORAGE_PREFIX}${user.id}`)!,
    );
    expect(seen[101]).toBe(
      updateKey(application({ status: ApplicantStatus.INTERVIEW })),
    );
  });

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
      'a.card__link',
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

  it('shows the interview time instead of "check your email"', async () => {
    await reply([
      application({
        id: 103,
        posting_title: 'QA Tester',
        status: ApplicantStatus.INTERVIEW,
        next_interview: {
          id: 5,
          scheduled_at: '2026-12-09T06:00:00.000Z',
          duration_minutes: 60,
          mode: InterviewMode.ONLINE,
          location: null,
          meeting_url: 'https://meet.google.com/abc',
          notes: null,
        },
      }),
    ]);
    const card = column('Interviews');
    expect(card.textContent).toContain(
      'Interview: Wed, Dec 9 · 2:00 PM · Online',
    );
    expect(card.textContent).not.toContain('Check your email for the schedule');
    expect(
      card.querySelector('a[href="https://meet.google.com/abc"]'),
    ).not.toBeNull();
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

  describe('a resume that never uploaded', () => {
    const fileInput = () =>
      fixture.nativeElement.querySelector(
        '.tf-resume-missing input[type=file]',
      ) as HTMLInputElement | null;
    const pick = (file: File) => {
      const input = fileInput()!;
      Object.defineProperty(input, 'files', {
        value: [file],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const pdf = new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' });

    it('only shows "Add your resume" when it is missing', async () => {
      await reply([application({ has_resume: true })]);
      expect(fileInput()).toBeNull();
    });

    it('uploads it from the card, then hides the prompt', async () => {
      await reply([application({ has_resume: false })]);
      expect(text()).toContain("Your resume didn't upload.");
      pick(pdf);
      const req = http.expectOne(`${environment.apiUrl}/resumes`);
      expect((req.request.body as FormData).get('application_id')).toBe('101');
      req.flush({ message: 'ok', resume: {} });
      await settle();
      expect(fileInput()).toBeNull();
      expect(text()).toContain('Resume added.');
    });

    it('refuses a file that is not a PDF, without uploading', async () => {
      await reply([application({ has_resume: false })]);
      pick(new File(['hi'], 'cv.docx'));
      http.expectNone(`${environment.apiUrl}/resumes`);
      expect(text()).toContain('Choose a PDF file.');
    });
  });

  describe('answering an offer', () => {
    const OPEN_OFFER = application({
      id: 102,
      job_posting_id: 8,
      posting_title: 'HR Associate',
      status: ApplicantStatus.OFFER,
      can_respond: true,
      next_interview: null,
    });
    const acceptUrl = `${environment.apiUrl}/applications/102/offer/accept`;
    const declineUrl = `${environment.apiUrl}/applications/102/offer/decline`;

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

    const el = () => fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === label,
      );
    const click = async (label: string) => {
      button(label)!.click();
      await settle();
    };
    const dialog = () => el().querySelector('dialog') as HTMLDialogElement;

    it('shows Accept and Decline on an open offer', async () => {
      await reply([OPEN_OFFER]);
      expect(column('Offers').textContent).toContain('You have an offer!');
      expect(button('Accept offer')).toBeTruthy();
      expect(button('Decline')).toBeTruthy();
    });

    it('accepts after confirming, then shows the next steps', async () => {
      await reply([OPEN_OFFER]);
      await click('Accept offer');
      expect(dialog().open).toBe(true);
      expect(dialog().textContent).toContain('start date');
      http.expectNone(acceptUrl);

      const confirm =
        dialog().querySelector<HTMLButtonElement>('.tf-btn--primary')!;
      confirm.click();
      await settle();
      const req = http.expectOne(acceptUrl);
      expect(req.request.method).toBe('POST');
      req.flush({
        message: 'Offer accepted.',
        application: {
          ...OPEN_OFFER,
          status: ApplicantStatus.OFFER_ACCEPTED,
          can_respond: false,
          next_interview: null,
          offer_responded_at: '2026-12-03T06:00:00Z',
        },
      });
      await settle();

      expect(dialog().open).toBe(false);
      expect(button('Accept offer')).toBeUndefined();
      expect(column('Offers').textContent).toContain('Offer accepted');
      expect(column('Offers').textContent).toContain('start date');
      expect(text()).toContain('You accepted the offer for HR Associate.');
    });

    it('moves a declined offer to Closed', async () => {
      await reply([OPEN_OFFER]);
      await click('Decline');
      expect(dialog().textContent).toContain("can't undo this");
      dialog().querySelector<HTMLButtonElement>('.tf-btn--danger')!.click();
      await settle();
      http.expectOne(declineUrl).flush({
        message: 'Offer declined.',
        application: {
          ...OPEN_OFFER,
          status: ApplicantStatus.OFFER_DECLINED,
          can_respond: false,
          next_interview: null,
        },
      });
      await settle();

      expect(column('Offers').textContent).not.toContain('HR Associate');
      expect(tab('Closed').textContent).toContain('1');
      expect(text()).toContain("It's now under Closed.");
    });

    it('keeps the dialog open with the error when sending fails', async () => {
      await reply([OPEN_OFFER]);
      await click('Accept offer');
      dialog().querySelector<HTMLButtonElement>('.tf-btn--primary')!.click();
      await settle();
      http
        .expectOne(acceptUrl)
        .flush(null, { status: 500, statusText: 'Server Error' });
      await settle();

      expect(dialog().open).toBe(true);
      expect(dialog().textContent).toContain('Could not send your answer.');
      // They can try again.
      expect(button('Try again')).toBeTruthy();
    });

    it('reloads when the offer is no longer open (409)', async () => {
      await reply([OPEN_OFFER]);
      await click('Accept offer');
      dialog().querySelector<HTMLButtonElement>('.tf-btn--primary')!.click();
      await settle();
      http
        .expectOne(acceptUrl)
        .flush(
          { error: 'You already accepted this offer.' },
          { status: 409, statusText: 'Conflict' },
        );
      await settle();

      expect(dialog().textContent).toContain(
        'You already accepted this offer.',
      );
      expect(button('Close')).toBeTruthy();
      expect(button('Try again')).toBeUndefined();
      await reply([
        {
          ...OPEN_OFFER,
          status: ApplicantStatus.OFFER_ACCEPTED,
          can_respond: false,
          next_interview: null,
        },
      ]);
      expect(column('Offers').textContent).toContain('Offer accepted');
    });
  });

  describe('after answering, and with several offers', () => {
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

    const ACCEPTED = application({
      id: 201,
      posting_title: 'Web Developer',
      status: ApplicantStatus.OFFER_ACCEPTED,
      offer_responded_at: '2026-12-03T06:00:00Z',
    });
    const OPEN = application({
      id: 202,
      job_posting_id: 9,
      posting_title: 'Graphic Designer',
      status: ApplicantStatus.OFFER,
      can_respond: true,
      next_interview: null,
    });
    const OPEN_TOO = application({
      id: 203,
      job_posting_id: 10,
      posting_title: 'QA Tester',
      posting_location: 'Cavite',
      posting_salary_min: 30000,
      posting_salary_max: 40000,
      posting_employment_type: 'Full-time',
      status: ApplicantStatus.OFFER,
      can_respond: true,
      next_interview: null,
    });

    const el = () => fixture.nativeElement as HTMLElement;
    const button = (label: string, root: ParentNode = el()) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === label,
      );
    const dialog = (id: string) =>
      el().querySelector(`dialog[aria-labelledby=${id}]`) as HTMLDialogElement;
    const contactUrl = `${environment.apiUrl}/applications/201/contact`;

    it('only lets them decline other offers once one is accepted', async () => {
      await reply([ACCEPTED, OPEN]);
      expect(column('Offers').textContent).toContain(
        'You already accepted Web Developer',
      );
      expect(button('Accept offer')).toBeUndefined();
      expect(button('Decline')).toBeTruthy();
    });

    it('warns that accepting declines their other open offers', async () => {
      await reply([OPEN, OPEN_TOO]);
      button('Accept offer')!.click();
      await settle();
      expect(dialog('answer-title').textContent).toContain(
        'Accepting this also declines: QA Tester',
      );
    });

    it('compares offers side by side and answers from there', async () => {
      await reply([OPEN, OPEN_TOO]);
      button('Compare offers')!.click();
      await settle();
      const compare = dialog('compare-title');
      expect(compare.open).toBe(true);
      const cols = compare.querySelectorAll('.compare__col');
      expect(cols.length).toBe(2);
      expect(compare.textContent).toContain('Cavite');
      // Pay the posting gives, or "Not listed" when it gives none.
      expect(cols[1].textContent).toContain('₱30,000 – ₱40,000 a month');
      expect(cols[1].textContent).toContain('Full-time');
      expect(cols[0].textContent).toContain('Pay not listed');
      expect(cols[0].querySelectorAll('.compare__more li').length).toBe(2);

      button('Accept', cols[1])!.click();
      await settle();
      expect(compare.open).toBe(false);
      expect(dialog('answer-title').textContent).toContain(
        'Accept the offer for QA Tester?',
      );
    });

    it('has no Compare button with a single offer', async () => {
      await reply([OPEN]);
      expect(button('Compare offers')).toBeUndefined();
    });

    it('sends a message to the hiring team after answering', async () => {
      await reply([ACCEPTED]);
      button('Contact the hiring team')!.click();
      await settle();
      const send = button('Send message', dialog('contact-title'))!;
      expect(send.disabled).toBe(true);

      const box = dialog('contact-title').querySelector('textarea')!;
      box.value = 'Can I start a week later?';
      box.dispatchEvent(new Event('input'));
      await settle();
      expect(send.disabled).toBe(false);
      send.click();
      await settle();

      const req = http.expectOne(contactUrl);
      expect(req.request.body).toEqual({
        message: 'Can I start a week later?',
      });
      req.flush({ message: 'Message sent to the hiring team.' });
      await settle();
      expect(dialog('contact-title').open).toBe(false);
      expect(text()).toContain('Message sent to the hiring team');
    });

    it('keeps the message and shows why when sending fails', async () => {
      await reply([ACCEPTED]);
      button('Contact the hiring team')!.click();
      await settle();
      const box = dialog('contact-title').querySelector('textarea')!;
      box.value = 'Can I start a week later?';
      box.dispatchEvent(new Event('input'));
      await settle();
      button('Send message', dialog('contact-title'))!.click();
      await settle();
      http
        .expectOne(contactUrl)
        .flush(
          { error: "You've sent a few messages already." },
          { status: 429, statusText: 'Too Many Requests' },
        );
      await settle();

      expect(dialog('contact-title').open).toBe(true);
      expect(dialog('contact-title').textContent).toContain(
        "You've sent a few messages already.",
      );
      expect(box.value).toBe('Can I start a week later?');
    });

    it('does not offer Contact before an offer is answered', async () => {
      await reply([OPEN]);
      expect(button('Contact the hiring team')).toBeUndefined();
    });
  });
});
