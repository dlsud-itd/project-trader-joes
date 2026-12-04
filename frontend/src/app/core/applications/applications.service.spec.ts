import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import {
  ApplicantStatus,
  ApplicationRow,
  KanbanStage,
  MyApplication,
  StageUpdate,
} from './applications.models';
import { ApplicationsService } from './applications.service';

const APPLICATIONS_URL = `${environment.apiUrl}/applications`;

const row: ApplicationRow = {
  id: 101,
  job_posting_id: 1,
  posting_title: 'Frontend Developer Intern',
  full_name: 'Mei-Lin Chen',
  email: 'meilin.chen@example.com',
  phone: null,
  portfolio_url: null,
  cover_note: null,
  kanban_stage: KanbanStage.SCREENING,
  offer_response: null,
  offer_responded_at: null,
  submitted_at: '2026-10-21T02:10:00Z',
  resume: null,
  screening: null,
  rating: { average: null, count: 0 },
  my_rating: null,
  note_count: 0,
};

describe('ApplicationsService', () => {
  let service: ApplicationsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApplicationsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists every application', () => {
    let result: ApplicationRow[] = [];
    service.list().subscribe((list: ApplicationRow[]) => (result = list));

    const req = http.expectOne(APPLICATIONS_URL);
    expect(req.request.method).toBe('GET');
    req.flush([row]);

    expect(result).toEqual([row]);
  });

  it("loads the signed-in applicant's own applications", () => {
    const mine: MyApplication = {
      id: 101,
      job_posting_id: 1,
      posting_title: 'Frontend Developer Intern',
      posting_department: 'IT',
      posting_location: 'Manila',
      posting_description: 'About the role.',
      posting_requirements: 'Angular\nTypeScript',
      posting_salary_min: null,
      posting_salary_max: null,
      posting_employment_type: null,
      posting_work_setup: null,
      submitted_at: '2026-10-21T02:10:00Z',
      status: ApplicantStatus.UNDER_REVIEW,
      can_respond: false,
      next_interview: null,
      offer_responded_at: null,
    };
    let result: MyApplication[] = [];
    service.getMine().subscribe((list: MyApplication[]) => (result = list));

    const req = http.expectOne(`${APPLICATIONS_URL}/mine`);
    expect(req.request.method).toBe('GET');
    req.flush([mine]);

    expect(result).toEqual([mine]);
  });

  it('loads one application by id', () => {
    let result: ApplicationRow | undefined;
    service.get(101).subscribe((one: ApplicationRow) => (result = one));

    http.expectOne(`${APPLICATIONS_URL}/101`).flush(row);

    expect(result).toEqual(row);
  });

  it('saves a new stage and returns the saved application', () => {
    const saved: StageUpdate = {
      id: 101,
      kanban_stage: KanbanStage.INTERVIEW,
      updated_at: '2026-11-06T03:00:00Z',
    };
    let result: StageUpdate | undefined;
    service
      .updateStage(101, KanbanStage.INTERVIEW)
      .subscribe((update: StageUpdate) => (result = update));

    const req = http.expectOne(`${APPLICATIONS_URL}/101/stage`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ kanban_stage: 'Interview' });
    req.flush({
      message: 'Application stage updated successfully.',
      application: saved,
    });

    expect(result).toEqual(saved);
  });
});
