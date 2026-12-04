import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuditEvent, AuditPage, KanbanStage } from '../../core/applications';
import { AuditLog, toneOf } from './audit-log';

const API = environment.apiUrl;

const event = (id: number, extra: Partial<AuditEvent> = {}): AuditEvent => ({
  id,
  application_id: 11,
  type: 'stage_changed',
  actor_id: 1,
  actor_name: 'Maria Santos',
  from_stage: KanbanStage.SCREENING,
  to_stage: KanbanStage.INTERVIEW,
  detail: 'Applicant emailed.',
  created_at: '2026-12-03T02:00:00Z',
  applicant_name: 'Ana Reyes',
  posting_id: 7,
  posting_title: 'QA Analyst',
  ...extra,
});

describe('AuditLog', () => {
  let fixture: ComponentFixture<AuditLog>;
  let http: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => (el().textContent ?? '').replace(/\s+/g, ' ');

  /** Answers the page's next activity request, checking its query. */
  function answer(page: AuditPage, query: Record<string, string> = {}) {
    const req = http.expectOne((r) => r.url === `${API}/activity`);
    for (const [k, v] of Object.entries(query)) {
      expect(req.request.params.get(k)).toBe(v);
    }
    req.flush(page);
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AuditLog);
    fixture.detectChanges();
    http.expectOne(`${API}/users`).flush([
      {
        id: 1,
        first_name: 'Maria',
        last_name: 'Santos',
        role: 'manager',
      },
      { id: 9, first_name: 'Ana', last_name: 'Reyes', role: 'applicant' },
    ]);
    http
      .expectOne((r) => r.url === `${API}/job-postings`)
      .flush([{ id: 7, title: 'QA Analyst' }]);
  });

  afterEach(() => http.verify());

  it('says who did what to whom, with a link to the applicant', () => {
    answer({
      events: [
        event(2),
        event(1, { type: 'applied', actor_name: 'Applicant' }),
      ],
      next_before: null,
    });
    expect(text()).toContain(
      'Maria Santos moved Ana Reyes from Screening to Interview',
    );
    expect(text()).toContain('Ana Reyes applied');
    expect(text()).toContain('Applicant emailed.');
    expect(el().querySelector('.row__where a')?.getAttribute('href')).toBe(
      '/applications/11',
    );
    expect(el().querySelector('.more')).toBeNull();
  });

  it('lists only staff in the Who filter', () => {
    answer({ events: [], next_before: null });
    const who = Array.from(
      el().querySelectorAll('select')[0].querySelectorAll('option'),
    ).map((o) => o.textContent?.trim());
    expect(who).toEqual(['Anyone', 'Maria Santos']);
  });

  it('filters, then clears', () => {
    answer({ events: [event(1)], next_before: null });
    const kind = el().querySelectorAll('select')[2];
    kind.value = 'offer_recommended';
    kind.dispatchEvent(new Event('change'));
    answer({ events: [], next_before: null }, { type: 'offer_recommended' });
    expect(text()).toContain('Nothing matches these filters.');

    el().querySelector<HTMLButtonElement>('.filters .tf-btn')!.click();
    answer({ events: [event(1)], next_before: null });
    expect(el().querySelectorAll('.row').length).toBe(1);
  });

  it('loads older rows on request', () => {
    answer({ events: [event(5)], next_before: 5 });
    el().querySelector<HTMLButtonElement>('.more')!.click();
    answer({ events: [event(4)], next_before: null }, { before: '5' });
    expect(el().querySelectorAll('.row').length).toBe(2);
    expect(el().querySelector('.more')).toBeNull();
  });

  describe('Download Excel', () => {
    const button = () =>
      [...el().querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Download Excel'),
      ) as HTMLButtonElement;

    let click: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:xlsx');
      URL.revokeObjectURL = vi.fn();
      click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
    });
    afterEach(() => click.mockRestore());

    it('is off until there is something to download', () => {
      answer({ events: [], next_before: null });
      expect(button().disabled).toBe(true);
    });

    it('downloads what the filters match, with the server file name', () => {
      answer({ events: [event(1)], next_before: 1 });
      const posting = el().querySelectorAll('select')[1] as HTMLSelectElement;
      posting.value = '7';
      posting.dispatchEvent(new Event('change'));
      answer({ events: [event(1)], next_before: null });

      button().click();
      const req = http.expectOne((r) => r.url === `${API}/activity/export`);
      expect(req.request.params.get('posting_id')).toBe('7');
      expect(req.request.params.has('before')).toBe(false);
      req.flush(new Blob(['Date']), {
        headers: {
          'Content-Disposition':
            'attachment; filename="activity-log-2026-12-03.xlsx"',
          'X-Rows-Left-Out': 'false',
        },
      });
      fixture.detectChanges();

      expect(click).toHaveBeenCalledTimes(1);
      const link = click.mock.contexts[0] as HTMLAnchorElement;
      expect(link.download).toBe('activity-log-2026-12-03.xlsx');
      expect(text()).not.toContain('newest 5,000');
    });

    it('says when older rows were left out', () => {
      answer({ events: [event(1)], next_before: null });
      button().click();
      http
        .expectOne((r) => r.url === `${API}/activity/export`)
        .flush(new Blob(['Date']), {
          headers: { 'X-Rows-Left-Out': 'true' },
        });
      fixture.detectChanges();
      expect(text()).toContain('Only the newest 5,000 rows were included');
    });

    it('says when the file could not be made', () => {
      answer({ events: [event(1)], next_before: null });
      button().click();
      http
        .expectOne((r) => r.url === `${API}/activity/export`)
        .flush(new Blob(['x']), { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();
      expect(text()).toContain('Could not make the file');
      expect(click).not.toHaveBeenCalled();
    });
  });
});

describe('toneOf', () => {
  const event = (type: string, to_stage: string | null = null) =>
    ({ type, to_stage }) as unknown as AuditEvent;

  it('colours outcomes good or bad', () => {
    expect(toneOf(event('offer_accepted'))).toBe('good');
    expect(toneOf(event('stage_changed', 'Offer'))).toBe('good');
    expect(toneOf(event('stage_changed', 'Rejected'))).toBe('bad');
    expect(toneOf(event('offer_declined'))).toBe('bad');
  });

  it('keeps ordinary moves plain', () => {
    expect(toneOf(event('stage_changed', 'Interview'))).toBe('plain');
    expect(toneOf(event('applied'))).toBe('plain');
    expect(toneOf(event('interview_scheduled'))).toBe('info');
  });
});
