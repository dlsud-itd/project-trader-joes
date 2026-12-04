import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApplicationRow, KanbanStage } from '../../core/applications';
import { UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { formatFileSize } from '../../shared/resume-viewer';
import {
  DEFAULT_QUERY,
  sortApplications,
} from '../applications/applicant-search';
import { TEST_APPLICATIONS } from '../applications/test-applications';
import { ApplicantProfile, displayUrl } from './applicant-profile';

const API = environment.apiUrl;

/** Applicant with a resume on file. */
const WITH_RESUME = '101';
/** Applicant whose resume upload never finished. */
const WITHOUT_RESUME = '105';

const byId = (id: string) =>
  TEST_APPLICATIONS.find((r) => r.id === Number(id)) as ApplicationRow;

describe('Applicant profile page', () => {
  let fixture: ComponentFixture<ApplicantProfile>;
  let http: HttpTestingController;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  const button = (label: string) =>
    Array.from(el().querySelectorAll('button')).find((b) =>
      b.textContent?.includes(label),
    );

  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };

  /**
   * Opens the page; the application request stays open for the test. With
   * no list order in history, the page also loads the list for Previous /
   * Next, answered here.
   */
  function render(
    id: string,
    { canMove = false, role = UserRole.MANAGER } = {},
  ) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            user: signal(null),
            hasRole: (asked: UserRole) => canMove && asked === role,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ApplicantProfile);
    fixture.componentRef.setInput('id', id);
    fixture.detectChanges();
    http
      .match(`${API}/applications`)
      .forEach((req) => req.flush(structuredClone(TEST_APPLICATIONS)));
  }

  /**
   * Opens the page and answers the application request. Only re-renders:
   * waiting for the page to settle would hang on the open resume request.
   */
  function renderLoaded(id: string) {
    render(id);
    http
      .expectOne(`${API}/applications/${id}`)
      .flush(structuredClone(byId(id)));
    fixture.detectChanges();
  }

  afterEach(() => {
    // The Notes and rating card loads on its own; its spec tests it.
    http.match((req) => /\/(notes|rating)$/.test(req.url));
    // And the Activity card.
    http.match((req) => req.url.endsWith('/activity'));
    // So does the Offer recommendation card.
    http.match((req) => req.url.endsWith('/offer-recommendation'));
    // So does the Interviews card.
    http.match((req) => /\/interviews$/.test(req.url));
    // Tests about the header leave the resume file request open.
    http.match((req) => /\/resumes\/\d+\/file$/.test(req.url));
    http.verify();
  });

  it('shows the team rating and the Notes and rating card', async () => {
    renderLoaded(WITH_RESUME);
    http.expectOne(`${API}/resumes/101/file`).flush(new Blob(['%PDF']));

    const badge = el().querySelector('.head app-rating-average');
    expect(badge?.textContent).toContain('4.5');
    expect(el().querySelector('app-notes-and-rating')).not.toBeNull();
    expect(text()).toContain('Notes and rating');
  });

  it('loads the applicant from the API', async () => {
    render(WITH_RESUME);
    expect(text()).toContain('Loading applicant…');

    http
      .expectOne(`${API}/applications/${WITH_RESUME}`)
      .flush(byId(WITH_RESUME));
    fixture.detectChanges();
    http.expectOne(`${API}/resumes/101/file`).flush(new Blob(['%PDF']));

    expect(el().querySelector('h1')?.textContent).toContain('Mei-Lin Chen');
    expect(text()).toContain('Frontend Developer Intern');
    expect(text()).toContain('+63 917 555 0101');
    expect(text()).toContain('meilin.dev');
    expect(text()).toContain('I have shipped Angular features');
  });

  it('shows the resume in an inline viewer once it loads', async () => {
    renderLoaded(WITH_RESUME);
    expect(el().querySelector('.loading')).not.toBeNull();

    http.expectOne(`${API}/resumes/101/file`).flush(new Blob(['%PDF']));
    await settle();

    const frame = el().querySelector('iframe');
    expect(frame?.getAttribute('src')).toMatch(/^blob:/);
    expect(frame?.title).toBe('Resume of Mei-Lin Chen');
    expect(text()).toContain('Mei-Lin-Chen-Resume.pdf');
    expect(text()).toContain('Download');
  });

  it('offers a retry when the resume fails to load', async () => {
    renderLoaded(WITH_RESUME);
    http
      .expectOne(`${API}/resumes/101/file`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(text()).toContain('Could not load the resume.');
    button('Try again')?.click();
    fixture.detectChanges();
    http.expectOne(`${API}/resumes/101/file`).flush(new Blob(['%PDF']));
  });

  it('says so when no resume was uploaded, and does not score it', async () => {
    renderLoaded(WITHOUT_RESUME);

    expect(text()).toContain('No resume uploaded');
    expect(el().querySelector('iframe')).toBeNull();

    button('Score resume')?.click();
    fixture.detectChanges();
    http.expectNone(`${API}/ai-screenings`);
    expect(text()).toContain('has not uploaded a resume yet');
  });

  it('re-scores the resume through the AI screening API', async () => {
    renderLoaded(WITH_RESUME);
    http.expectOne(`${API}/resumes/101/file`).flush(new Blob(['%PDF']));
    await settle();

    button('Re-score')?.click();
    fixture.detectChanges();
    const req = http.expectOne(`${API}/ai-screenings`);
    expect(req.request.body).toEqual({ application_id: 101, retry: true });
    req.flush({
      message: 'ok',
      screening: { ...byId(WITH_RESUME).screening!, fit_score: 95 },
    });
    await settle();

    expect(el().querySelector('app-fit-score-card')?.textContent).toContain(
      '95',
    );
  });

  it('shows a not-found message for an unknown id', async () => {
    render('9999');
    http
      .expectOne(`${API}/applications/9999`)
      .flush(
        { error: 'Application not found.' },
        { status: 404, statusText: 'Not Found' },
      );
    await settle();

    expect(text()).toContain('Applicant not found');
  });

  it('shows other load errors with a retry', async () => {
    render(WITH_RESUME);
    http
      .expectOne(`${API}/applications/${WITH_RESUME}`)
      .flush(
        { error: 'Something broke.' },
        { status: 500, statusText: 'Server Error' },
      );
    await settle();
    expect(text()).toContain('Something broke.');

    button('Try again')?.click();
    http
      .expectOne(`${API}/applications/${WITH_RESUME}`)
      .flush(byId(WITH_RESUME));
    fixture.detectChanges();
    http.expectOne(`${API}/resumes/101/file`).flush(new Blob(['%PDF']));
    expect(el().querySelector('h1')?.textContent).toContain('Mei-Lin Chen');
  });
  describe('Previous / Next applicant', () => {
    afterEach(() => history.replaceState(null, ''));

    const steps = () =>
      (fixture.nativeElement as HTMLElement).querySelector('.stepper');

    it('steps through the list in the order it was opened from', () => {
      history.replaceState({ order: [105, 101, 102] }, '');
      renderLoaded(WITH_RESUME);
      // The order came from the list, so the page doesn't load it again.
      http.expectNone(`${API}/applications`);

      expect(steps()?.textContent).toContain('2 of 3');
      const links = Array.from(steps()!.querySelectorAll('a'));
      expect(links.map((a) => a.getAttribute('href'))).toEqual([
        '/applications/105',
        '/applications/102',
      ]);
    });

    it('falls back to every applicant, best fit first, from a direct link', () => {
      renderLoaded(WITH_RESUME);
      const order = sortApplications(TEST_APPLICATIONS, [
        DEFAULT_QUERY.sort,
        DEFAULT_QUERY.thenBy,
      ]).map((row) => row.id);
      expect(steps()?.textContent).toContain(
        `${order.indexOf(Number(WITH_RESUME)) + 1} of ${order.length}`,
      );
    });
  });

  describe('stage', () => {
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
    const tile = (stage: KanbanStage) =>
      Array.from(el().querySelectorAll<HTMLButtonElement>('.tile')).find(
        (b) => b.textContent?.trim() === stage,
      )!;
    const pill = () =>
      el().querySelector('.head .tf-stage')?.textContent?.trim();
    const open = () => {
      render(WITH_RESUME, { canMove: true });
      http
        .expectOne(`${API}/applications/${WITH_RESUME}`)
        .flush(structuredClone(byId(WITH_RESUME)));
      fixture.detectChanges();
    };
    const click = (button: HTMLElement) => {
      button.click();
      fixture.detectChanges();
    };
    const savedAs = (stage: string) => ({
      message: 'ok',
      application: {
        id: Number(WITH_RESUME),
        kanban_stage: stage,
        updated_at: '2026-12-03T00:00:00Z',
      },
    });

    it('asks before a move that emails the applicant, then saves it', () => {
      open();
      click(tile(KanbanStage.REJECTED));
      expect(el().querySelector('#move-title')?.textContent).toContain(
        'Reject',
      );
      expect(
        el().querySelector('#move-title')?.closest('dialog')?.textContent,
      ).toContain('can’t be taken back');
      http.expectNone(`${API}/applications/${WITH_RESUME}/stage`);

      // Rejecting needs a reason first.
      const danger = () =>
        el().querySelector<HTMLButtonElement>(
          '.confirm__actions .tf-btn--danger',
        )!;
      expect(danger().disabled).toBe(true);
      const reason = el().querySelector<HTMLSelectElement>(
        'app-reject-reason select',
      )!;
      reason.value = 'Did not show up';
      reason.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      click(danger());
      const req = http.expectOne(`${API}/applications/${WITH_RESUME}/stage`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({
        kanban_stage: 'Rejected',
        reason: 'Did not show up',
      });
      req.flush(savedAs('Rejected'));
      fixture.detectChanges();

      expect(pill()).toBe('Rejected');
      expect(el().querySelector('.tf-toasts')?.textContent).toContain(
        'will be emailed about the move to Rejected.',
      );
    });

    it('opens the interview scheduler when moving to Interview', () => {
      open();
      click(tile(KanbanStage.INTERVIEW));
      expect(
        el().querySelector('#interview-title')?.closest('dialog')?.open,
      ).toBe(true);
      expect(el().querySelector('#interview-title')?.textContent).toContain(
        'Schedule an interview',
      );
      // Nothing is saved until a time is picked (or they skip it).
      http.expectNone(`${API}/applications/${WITH_RESUME}/stage`);
    });

    it('moves straight away when no email is sent', () => {
      open();
      click(tile(KanbanStage.APPLIED));
      http
        .expectOne(`${API}/applications/${WITH_RESUME}/stage`)
        .flush(savedAs('Applied'));
      fixture.detectChanges();

      expect(pill()).toBe('Applied');
    });

    it('marks only applicants at Offer as Declined', () => {
      render(WITH_RESUME, { canMove: true });
      http
        .expectOne(`${API}/applications/${WITH_RESUME}`)
        .flush(
          structuredClone({ ...byId(WITH_RESUME), kanban_stage: 'Interview' }),
        );
      fixture.detectChanges();
      expect(tile(KanbanStage.DECLINED).disabled).toBe(true);
      expect(tile(KanbanStage.DECLINED).title).toContain(
        'Only an applicant at Offer',
      );
    });

    it('records a decline the applicant gave by phone or email', () => {
      render(WITH_RESUME, { canMove: true });
      http.expectOne(`${API}/applications/${WITH_RESUME}`).flush(
        structuredClone({
          ...byId(WITH_RESUME),
          kanban_stage: 'Offer',
          offer_response: null,
        }),
      );
      fixture.detectChanges();

      click(tile(KanbanStage.DECLINED));
      expect(el().querySelector('#move-title')?.textContent).toContain(
        'declined',
      );
      http.expectNone(`${API}/applications/${WITH_RESUME}/stage`);
      click(
        el().querySelector<HTMLButtonElement>(
          '.confirm__actions .tf-btn--danger',
        )!,
      );
      const req = http.expectOne(`${API}/applications/${WITH_RESUME}/stage`);
      expect(req.request.body).toEqual({ kanban_stage: 'Declined' });
      req.flush(savedAs('Declined'));
      fixture.detectChanges();
      expect(pill()).toBe('Declined');
    });

    it('goes back to the old stage when the move fails', () => {
      open();
      const before = byId(WITH_RESUME).kanban_stage;
      click(tile(KanbanStage.APPLIED));
      http.expectOne(`${API}/applications/${WITH_RESUME}/stage`).flush(
        {
          error:
            'You can only move applicants on job postings you are assigned to.',
        },
        { status: 403, statusText: 'Forbidden' },
      );
      fixture.detectChanges();

      expect(pill()).toBe(before);
      expect(el().querySelector('.tf-toasts')?.textContent).toContain(
        'assigned to',
      );
    });

    it('leaves Offer to the manager when a recruiter is signed in', () => {
      render(WITH_RESUME, { canMove: true, role: UserRole.RECRUITER });
      http
        .expectOne(`${API}/applications/${WITH_RESUME}`)
        .flush(
          structuredClone({ ...byId(WITH_RESUME), kanban_stage: 'Interview' }),
        );
      fixture.detectChanges();

      expect(tile(KanbanStage.OFFER).disabled).toBe(true);
      expect(tile(KanbanStage.OFFER).title).toContain(
        'Only a recruitment manager',
      );
      expect(tile(KanbanStage.REJECTED).disabled).toBe(false);
      // No "Move to Offer" button for them.
      expect(el().querySelector('.head__actions .tf-btn--primary')).toBeNull();
    });

    it('is read-only for anyone who cannot move applicants', () => {
      renderLoaded(WITH_RESUME);
      const tiles = Array.from(
        el().querySelectorAll<HTMLButtonElement>('.tile'),
      );
      expect(tiles).toHaveLength(6);
      expect(tiles.every((b) => b.disabled)).toBe(true);
      expect(el().querySelector('.head__actions .tf-btn--primary')).toBeNull();
    });
  });
});

describe('displayUrl', () => {
  it('drops the scheme and trailing slash', () => {
    expect(displayUrl('https://meilin.dev/')).toBe('meilin.dev');
    expect(displayUrl('http://github.com/kenjiw')).toBe('github.com/kenjiw');
  });
});

describe('formatFileSize', () => {
  it('shows KB under a megabyte, MB above', () => {
    expect(formatFileSize(2331)).toBe('2 KB');
    expect(formatFileSize(300)).toBe('1 KB');
    expect(formatFileSize(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});
