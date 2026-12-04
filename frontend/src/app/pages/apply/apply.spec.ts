import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { User, UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { PublicJobPosting } from '../../core/careers';
import { JobPostingStatus } from '../../core/job-postings';
import { ToastService } from '../../shared/toast/toast';
import { Apply } from './apply';

const API = environment.apiUrl;
const TOKEN = 'a'.repeat(64);

const posting: PublicJobPosting = {
  id: 7,
  title: 'Software Developer',
  department: 'IT',
  location: 'Cavite',
  description: 'Develop and maintain software applications.',
  requirements: 'JavaScript\nSQL',
  salary_min: null,
  salary_max: null,
  employment_type: null,
  work_setup: null,
  status: JobPostingStatus.OPEN,
  created_at: '2026-10-23T00:00:00Z',
};

const resume = new File([new Uint8Array(1000)], 'Juan CV.pdf', {
  type: 'application/pdf',
});

describe('Apply page', () => {
  let fixture: ComponentFixture<Apply>;
  let http: HttpTestingController;

  const text = () => fixture.nativeElement.textContent as string;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const type = (id: string, value: string) => {
    const input = fixture.debugElement.query(By.css(`#${id}`)).nativeElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const chooseResume = () => {
    const input = fixture.debugElement.query(
      By.css('input[type=file]'),
    ).nativeElement;
    Object.defineProperty(input, 'files', {
      value: [resume],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
  };
  const submit = async () => {
    fixture.debugElement.query(By.css('form')).triggerEventHandler('ngSubmit');
    fixture.detectChanges();
  };
  const fillRequired = () => {
    type('full_name', 'Juan Dela Cruz');
    type('email', 'juan@example.com');
    chooseResume();
    agreeToPrivacy();
    fixture.detectChanges();
  };
  const agreeToPrivacy = () =>
    (
      (fixture.nativeElement as HTMLElement).querySelector(
        'input[formControlName="accepted_privacy"]',
      ) as HTMLInputElement
    ).click();

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [Apply],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    fixture = TestBed.createComponent(Apply);
    fixture.componentRef.setInput('id', '7');
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(`${API}/job-postings/7`).flush(posting);
    await settle();
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  const signInAs = async (role: UserRole, isConfirmed = true) => {
    const user: User = {
      id: 3,
      email: 'paula@example.com',
      first_name: 'Paula',
      last_name: 'Ng',
      role,
      created_at: '2026-11-01T00:00:00Z',
      email_verified_at: isConfirmed ? '2026-11-01T00:00:00Z' : null,
    };
    TestBed.inject(AuthService)
      .login({ email: user.email, password: 'Password123' })
      .subscribe();
    http.expectOne(`${API}/auth/login`).flush({ token: TOKEN, user });
    await settle();
  };
  const valueOf = (id: string): string =>
    fixture.debugElement.query(By.css(`#${id}`)).nativeElement.value;
  /** The link on the thank-you screen with this text, if shown. */
  const doneLink = (label: string): HTMLAnchorElement | undefined =>
    fixture.debugElement
      .queryAll(By.css('.done a'))
      .map((el) => el.nativeElement as HTMLAnchorElement)
      .find((link) => link.textContent?.trim() === label);
  /** Answers the application and resume requests with success. */
  const finishSending = async () => {
    http.expectOne(`${API}/applications`).flush({
      message: 'Application submitted successfully.',
      application: {
        id: 101,
        job_posting_id: 7,
        kanban_stage: 'Applied',
        submitted_at: '',
      },
    });
    await settle();
    http
      .expectOne(`${API}/resumes`)
      .flush({ message: 'Resume uploaded successfully.', resume: {} });
    await settle();
  };

  it('fills in the name, and locks the email to the account', async () => {
    await signInAs(UserRole.APPLICANT);
    expect(valueOf('full_name')).toBe('Paula Ng');
    expect(valueOf('email')).toBe('paula@example.com');
    expect(
      fixture.debugElement.query(By.css('#email')).nativeElement.disabled,
    ).toBe(true);
  });

  it('keeps what the applicant already typed', async () => {
    type('full_name', 'Paula Mitchel Ng');
    await signInAs(UserRole.APPLICANT);
    expect(valueOf('full_name')).toBe('Paula Mitchel Ng');
    expect(valueOf('email')).toBe('paula@example.com');
  });

  it('does not fill in the form for staff', async () => {
    await signInAs(UserRole.RECRUITER);
    expect(valueOf('full_name')).toBe('');
  });

  it('asks before leaving once something is typed', () => {
    const page = fixture.componentInstance;
    expect(page.hasUnsavedChanges()).toBe(false);
    type('cover_note', 'I would love to join.');
    expect(page.hasUnsavedChanges()).toBe(true);
  });

  it('shows the role being applied for', () => {
    expect(text()).toContain('Apply for Software Developer');
  });

  it('sends nothing until the required fields are filled in', async () => {
    await submit();
    expect(text()).toContain('Enter your full name.');
    expect(text()).toContain('Enter a valid email address.');
    expect(text()).toContain('Attach your resume.');
    http.expectNone(`${API}/applications`);
  });

  it('checks optional fields only when they are filled in', async () => {
    fillRequired();
    type('phone', 'call me');
    type('portfolio_url', 'my portfolio');
    await submit();
    expect(text()).toContain('Enter a valid phone number');
    expect(text()).toContain('Enter a valid link');
    http.expectNone(`${API}/applications`);
  });

  it('sends the application, then the resume, then says thanks', async () => {
    fillRequired();
    // Copied without https://: it's added before sending.
    type('portfolio_url', ' www.github.com/juan ');
    await submit();

    const apply = http.expectOne(`${API}/applications`);
    // Skipped optional fields are left out.
    expect(apply.request.body).toEqual({
      job_posting_id: 7,
      full_name: 'Juan Dela Cruz',
      email: 'juan@example.com',
      portfolio_url: 'https://www.github.com/juan',
      accepted_privacy: true,
    });
    expect(text()).toContain('Sending application…');
    apply.flush({
      message: 'Application submitted successfully.',
      application: {
        id: 101,
        job_posting_id: 7,
        kanban_stage: 'Applied',
        submitted_at: '',
      },
    });
    await settle();

    const upload = http.expectOne(`${API}/resumes`);
    const form = upload.request.body as FormData;
    expect(form.get('application_id')).toBe('101');
    expect(form.has('upload_token')).toBe(false);
    expect((form.get('file') as File).name).toBe('Juan CV.pdf');
    upload.flush({ message: 'Resume uploaded successfully.', resume: {} });
    await settle();

    expect(text()).toContain('Application sent');
    expect(text()).toContain('juan@example.com');
    // Applying needs an account, so it can always be tracked.
    expect(doneLink('Track this application')).toBeDefined();
    expect(
      doneLink('Create an account with this email to track it'),
    ).toBeUndefined();
  });

  it('lets a signed-in applicant track the application', async () => {
    await signInAs(UserRole.APPLICANT);
    chooseResume();
    agreeToPrivacy();
    fixture.detectChanges();
    await submit();
    await finishSending();

    const track = doneLink('Track this application');
    expect(track?.getAttribute('href')).toBe('/careers/applications');
    expect(
      doneLink('Create an account with this email to track it'),
    ).toBeUndefined();
  });

  it('asks an unconfirmed applicant to confirm their email first', async () => {
    await signInAs(UserRole.APPLICANT, false);
    chooseResume();
    agreeToPrivacy();
    fixture.detectChanges();
    expect(text()).toContain('Confirm your email to apply.');
    await submit();
    http.expectNone(`${API}/applications`);
    expect(text()).toContain('Confirm your email first');

    const resend = [...fixture.nativeElement.querySelectorAll('button')].find(
      (b: HTMLButtonElement) => b.textContent?.includes('Send a new link'),
    ) as HTMLButtonElement;
    resend.click();
    http
      .expectOne(`${API}/auth/resend-confirmation`)
      .flush({ message: 'We sent a new confirmation link.' });
    await settle();
    expect(text()).toContain('We sent a new confirmation link.');
  });

  it('needs the privacy notice ticked before sending', async () => {
    type('full_name', 'Juan Dela Cruz');
    type('email', 'juan@example.com');
    chooseResume();
    agreeToPrivacy();
    agreeToPrivacy();
    fixture.detectChanges();
    const toast = TestBed.inject(ToastService);
    // Unticking doesn't nag; the reminder waits for Submit.
    expect(toast.message()).toBeNull();
    await submit();
    http.expectNone(`${API}/applications`);
    expect(toast.message()).toContain('Tick the box to agree');
    const box = (fixture.nativeElement as HTMLElement).querySelector(
      'input[formControlName="accepted_privacy"]',
    ) as HTMLInputElement;
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    toast.dismiss();
  });

  it('shows the API error when the application is refused', async () => {
    fillRequired();
    await submit();
    http.expectOne(`${API}/applications`).flush(
      {
        error: 'You have already applied for this position with this email.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    expect(text()).toContain(
      'You have already applied for this position with this email.',
    );
    expect(text()).toContain('Submit application');
  });

  it('resends only the resume when the upload fails', async () => {
    fillRequired();
    await submit();
    http.expectOne(`${API}/applications`).flush({
      message: 'Application submitted successfully.',
      application: {
        id: 101,
        job_posting_id: 7,
        kanban_stage: 'Applied',
        submitted_at: '',
      },
    });
    await settle();
    http
      .expectOne(`${API}/resumes`)
      .flush(
        { error: 'Upload a PDF file.' },
        { status: 400, statusText: 'Bad' },
      );
    await settle();

    expect(text()).toContain('Only the resume needs to be sent again.');
    const retry = fixture.debugElement
      .queryAll(By.css('button'))
      .find((b) => b.nativeElement.textContent.includes('Send resume again'))!;
    retry.nativeElement.click();
    fixture.detectChanges();

    // Only the resume is sent again, with the same application.
    http.expectNone(`${API}/applications`);
    http
      .expectOne(`${API}/resumes`)
      .flush({ message: 'Resume uploaded successfully.', resume: {} });
    await settle();
    expect(text()).toContain('Application sent');
  });
});

describe('Apply page for a closed role', () => {
  it('says the role is no longer accepting applications', async () => {
    TestBed.configureTestingModule({
      imports: [Apply],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    const fixture = TestBed.createComponent(Apply);
    fixture.componentRef.setInput('id', '7');
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http
      .expectOne(`${API}/job-postings/7`)
      .flush(
        { error: 'Job posting not found.' },
        { status: 404, statusText: 'Not Found' },
      );
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'no longer accepting applications',
    );
    expect(fixture.debugElement.query(By.css('form'))).toBeNull();
    http.verify();
  });
});
