import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import 'dotenv/config';
import { inArray } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { DB, type Database } from '../src/database/database.module.js';
import {
  aiScreenings,
  applications,
  jobPostings,
  resumes,
  users,
} from '../src/database/schema.js';
import { ResumeStorage } from '../src/resumes/resume-storage.js';
import { applicantAuth, removeApplicantAccounts } from './applicant-session.js';

type AuthHeader = { Authorization: string };

/**
 * Security and role permission audit (WBS 5.2.2.1), end to end:
 * - applicants can't reach manager or recruiter endpoints
 * - recruiters only see applicants of the postings they are assigned to
 * - only managers manage postings, assignments, and accounts
 * - My Applications never returns AI scores, ratings, or notes
 * - signed-in applicants get the public careers view of postings
 *
 * Runs against the database in backend/.env (seeded manager account
 * required). Everything created here is deleted afterwards.
 * Run with: npm run test:e2e
 */
describe('Role permissions (e2e)', () => {
  let app: INestApplication;
  let db: Database;
  let manager: AuthHeader;
  let recruiter: AuthHeader;
  let recruiterId: number;
  let applicant: AuthHeader;

  /** Posting the recruiter is assigned to, and one they are not. */
  let assignedPostingId: number;
  let otherPostingId: number;
  let closedPostingId: number;
  /** One application on each, with a resume and an AI screening. */
  let assignedAppId: number;
  let otherAppId: number;
  let assignedResumeId: number;
  let otherResumeId: number;
  let assignmentId: number;

  const stamp = Date.now();
  const recruiterEmail = `e2e.perm.recruiter.${stamp}@example.com`;
  const applicantEmail = `e2e.perm.applicant.${stamp}@example.com`;
  const pdf = Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n');

  const api = () => request(app.getHttpServer());

  const signIn = async (email: string, password: string) => {
    const { body } = await api()
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return {
      header: { Authorization: `Bearer ${body.token}` },
      id: body.user.id as number,
    };
  };

  const createPosting = async (title: string, status: 'open' | 'closed') => {
    const { body } = await api()
      .post('/api/job-postings')
      .set(manager)
      .send({
        title,
        department: 'IT',
        location: 'Cavite',
        description: 'Posting created by the permissions e2e test.',
        requirements: 'JavaScript\nSQL',
        status,
      })
      .expect(201);
    return body.job_posting.id as number;
  };

  /** Applies, then adds a resume and a finished screening straight in the DB. */
  const applyWithScreening = async (postingId: number, email: string) => {
    const { body } = await api()
      .post('/api/applications')
      .set(await applicantAuth(app, email))
      .send({
        job_posting_id: postingId,
        accepted_privacy: true,
        full_name: 'E2E Permissions',
        email,
      })
      .expect(201);
    const id = body.application.id as number;
    const [resume] = await db
      .insert(resumes)
      .values({
        application_id: id,
        file_url: '',
        file_name: 'cv.pdf',
        mime_type: 'application/pdf',
        size_bytes: pdf.length,
        data: pdf,
      })
      .returning({ id: resumes.id });
    await db.insert(aiScreenings).values({
      application_id: id,
      fit_score: 88,
      explanation: 'Internal only.',
      requirement_matches: [],
      status: 'completed',
    });
    return { id, resumeId: resume.id };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Resumes stay in the database, so downloads don't need Appwrite.
      .overrideProvider(ResumeStorage)
      .useValue(new ResumeStorage(new ConfigService({})))
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    db = app.get<Database>(DB);

    manager = (await signIn('manager@talentflow.dev', 'Manager123!')).header;

    // A fresh recruiter, so assignments made elsewhere can't leak in.
    await api()
      .post('/api/auth/register')
      .set(manager)
      .send({
        email: recruiterEmail,
        password: 'Password123',
        first_name: 'E2E',
        last_name: 'Recruiter',
        role: 'recruiter',
      })
      .expect(201);
    const asRecruiter = await signIn(recruiterEmail, 'Password123');
    recruiter = asRecruiter.header;
    recruiterId = asRecruiter.id;

    await api()
      .post('/api/auth/register-applicant')
      .send({
        email: applicantEmail,
        password: 'Password123',
        first_name: 'E2E',
        last_name: 'Applicant',
        accepted_privacy: true,
      })
      .expect(201);
    applicant = (await signIn(applicantEmail, 'Password123')).header;

    assignedPostingId = await createPosting('E2E Permissions mine', 'open');
    otherPostingId = await createPosting('E2E Permissions other', 'open');
    closedPostingId = await createPosting('E2E Permissions closed', 'closed');

    const { body } = await api()
      .post('/api/job-assignments')
      .set(manager)
      .send({ job_posting_id: assignedPostingId, user_id: recruiterId })
      .expect(201);
    assignmentId = body.assignment.id;

    ({ id: assignedAppId, resumeId: assignedResumeId } =
      await applyWithScreening(assignedPostingId, 'e2e.perm.one@example.com'));
    // The applicant's own application, on the posting the recruiter can't see.
    ({ id: otherAppId, resumeId: otherResumeId } = await applyWithScreening(
      otherPostingId,
      applicantEmail,
    ));

    // Internal review data on the applicant's application.
    await api()
      .post(`/api/applications/${otherAppId}/notes`)
      .set(manager)
      .send({ body: 'Internal note the applicant must never see.' })
      .expect(201);
    await api()
      .put(`/api/applications/${otherAppId}/rating`)
      .set(manager)
      .send({ rating: 2 })
      .expect(200);
  });

  afterAll(async () => {
    const postingIds = [assignedPostingId, otherPostingId, closedPostingId];
    const created = postingIds.filter(Boolean);
    if (created.length) {
      // Resumes, screenings, notes, and ratings go with their application.
      await db
        .delete(applications)
        .where(inArray(applications.job_posting_id, created));
      await db.delete(jobPostings).where(inArray(jobPostings.id, created));
    }
    // Assignments are removed with the recruiter (cascade).
    await db
      .delete(users)
      .where(inArray(users.email, [recruiterEmail, applicantEmail]));
    await removeApplicantAccounts(app);
    await app.close();
  });

  describe('recruiters see only their assigned postings', () => {
    it('lists only applicants of assigned postings', async () => {
      const { body } = await api()
        .get('/api/applications')
        .set(recruiter)
        .expect(200);
      const ids = body.map((a: { id: number }) => a.id);
      expect(ids).toContain(assignedAppId);
      expect(ids).not.toContain(otherAppId);
      expect(
        body.every(
          (a: { job_posting_id: number }) =>
            a.job_posting_id === assignedPostingId,
        ),
      ).toBe(true);
    });

    it('opens an assigned applicant but 404s on any other', async () => {
      await api()
        .get(`/api/applications/${assignedAppId}`)
        .set(recruiter)
        .expect(200);
      const { body } = await api()
        .get(`/api/applications/${otherAppId}`)
        .set(recruiter)
        .expect(404);
      expect(body.error).toBe('Application not found.');
    });

    it('downloads only resumes of assigned postings', async () => {
      await api()
        .get(`/api/resumes/${assignedResumeId}/file`)
        .set(recruiter)
        .expect(200);
      await api()
        .get(`/api/resumes/${otherResumeId}/file`)
        .set(recruiter)
        .expect(404);
    });

    it('reads and runs AI screenings only for assigned postings', async () => {
      const { body } = await api()
        .get(`/api/ai-screenings/${assignedAppId}`)
        .set(recruiter)
        .expect(200);
      expect(body.fit_score).toBe(88);

      await api()
        .get(`/api/ai-screenings/${otherAppId}`)
        .set(recruiter)
        .expect(404);
      // Refused before Gemini is ever called.
      await api()
        .post('/api/ai-screenings')
        .set(recruiter)
        .send({ application_id: otherAppId })
        .expect(404);
    });

    it('reads notes and ratings only for assigned postings', async () => {
      await api()
        .get(`/api/applications/${assignedAppId}/notes`)
        .set(recruiter)
        .expect(200);
      await api()
        .get(`/api/applications/${assignedAppId}/rating`)
        .set(recruiter)
        .expect(200);

      await api()
        .get(`/api/applications/${otherAppId}/notes`)
        .set(recruiter)
        .expect(404);
      await api()
        .get(`/api/applications/${otherAppId}/rating`)
        .set(recruiter)
        .expect(404);
      await api()
        .put(`/api/applications/${otherAppId}/rating`)
        .set(recruiter)
        .send({ rating: 5 })
        .expect(404);
    });

    it('still lets managers see every posting', async () => {
      const { body } = await api()
        .get('/api/applications')
        .set(manager)
        .expect(200);
      const ids = body.map((a: { id: number }) => a.id);
      expect(ids).toEqual(expect.arrayContaining([assignedAppId, otherAppId]));
      await api()
        .get(`/api/resumes/${otherResumeId}/file`)
        .set(manager)
        .expect(200);
      await api()
        .get(`/api/ai-screenings/${otherAppId}`)
        .set(manager)
        .expect(200);
    });

    it("can't manage postings, assignments, or accounts (403)", async () => {
      await api().post('/api/job-postings').set(recruiter).send({}).expect(403);
      await api()
        .patch(`/api/job-postings/${assignedPostingId}/status`)
        .set(recruiter)
        .send({ status: 'closed' })
        .expect(403);
      await api()
        .delete(`/api/job-postings/${otherPostingId}`)
        .set(recruiter)
        .expect(403);
      await api()
        .post('/api/job-assignments')
        .set(recruiter)
        .send({ job_posting_id: otherPostingId, user_id: recruiterId })
        .expect(403);
      await api()
        .delete(`/api/job-assignments/${assignmentId}`)
        .set(recruiter)
        .expect(403);
      await api().get('/api/users').set(recruiter).expect(403);
      await api()
        .post('/api/auth/register')
        .set(recruiter)
        .send({})
        .expect(403);
    });

    it('move applicants on their assigned postings only', async () => {
      await api()
        .patch(`/api/applications/${assignedAppId}/stage`)
        .set(recruiter)
        .send({ kanban_stage: 'Screening' })
        .expect(200);
      const res = await api()
        .patch(`/api/applications/${otherAppId}/stage`)
        .set(recruiter)
        .send({ kanban_stage: 'Screening' })
        .expect(403);
      expect(res.body.error).toMatch(/assigned to/);
    });

    it('leave the offer to a recruitment manager', async () => {
      const res = await api()
        .patch(`/api/applications/${assignedAppId}/stage`)
        .set(recruiter)
        .send({ kanban_stage: 'Offer' })
        .expect(403);
      expect(res.body.error).toMatch(/Only a recruitment manager/);
      // Declining or rejecting stays open to them.
      await api()
        .patch(`/api/applications/${assignedAppId}/stage`)
        .set(recruiter)
        .send({ kanban_stage: 'Rejected' })
        .expect(200);
    });
  });

  describe('applicants', () => {
    it('get 403 from every staff endpoint', async () => {
      const staffRoutes: [string, string][] = [
        ['get', '/api/applications'],
        ['get', `/api/applications/${otherAppId}`],
        ['patch', `/api/applications/${otherAppId}/stage`],
        ['get', `/api/applications/${otherAppId}/notes`],
        ['post', `/api/applications/${otherAppId}/notes`],
        ['get', `/api/applications/${otherAppId}/rating`],
        ['put', `/api/applications/${otherAppId}/rating`],
        ['get', `/api/resumes/${otherResumeId}/file`],
        ['get', `/api/ai-screenings/${otherAppId}`],
        ['post', '/api/ai-screenings'],
        ['get', '/api/dashboard'],
        ['get', '/api/job-assignments'],
        ['post', '/api/job-assignments'],
        ['get', '/api/users'],
        ['post', '/api/auth/register'],
        ['post', '/api/job-postings'],
        ['patch', `/api/job-postings/${otherPostingId}`],
        ['delete', `/api/job-postings/${otherPostingId}`],
      ];
      for (const [method, url] of staffRoutes) {
        const call = api()[method as 'get'](url).set(applicant);
        const { status } = await call.send({});
        expect(status, `${method.toUpperCase()} ${url}`).toBe(403);
      }
    });

    it('see My Applications without AI scores, ratings, or notes', async () => {
      const { body } = await api()
        .get('/api/applications/mine')
        .set(applicant)
        .expect(200);
      const item = body.find((a: { id: number }) => a.id === otherAppId);
      expect(Object.keys(item ?? {}).sort()).toEqual([
        'id',
        'job_posting_id',
        'posting_title',
        'status',
        'submitted_at',
      ]);
      const text = JSON.stringify(body);
      expect(text).not.toMatch(
        /fit_score|explanation|screening|rating|note|Internal/i,
      );
    });

    it('get the public careers view of postings, not the staff one', async () => {
      const { body: list } = await api()
        .get('/api/job-postings?status=closed')
        .set(applicant)
        .expect(200);
      const ids = list.map((p: { id: number }) => p.id);
      expect(ids).not.toContain(closedPostingId);
      for (const posting of list) {
        expect(posting).not.toHaveProperty('created_by');
        expect(posting).not.toHaveProperty('author');
      }

      await api()
        .get(`/api/job-postings/${closedPostingId}`)
        .set(applicant)
        .expect(404);
      const { body: open } = await api()
        .get(`/api/job-postings/${otherPostingId}`)
        .set(applicant)
        .expect(200);
      expect(open).not.toHaveProperty('created_by');

      // Staff still see closed postings and who made them.
      const { body: staffView } = await api()
        .get(`/api/job-postings/${closedPostingId}`)
        .set(recruiter)
        .expect(200);
      expect(staffView.author).toMatchObject({
        first_name: expect.any(String),
      });
    });
  });

  describe('assignment changes', () => {
    it('hides applicants again once the recruiter is taken off', async () => {
      await api()
        .delete(`/api/job-assignments/${assignmentId}`)
        .set(manager)
        .expect(200);

      const { body } = await api()
        .get('/api/applications')
        .set(recruiter)
        .expect(200);
      expect(body).toEqual([]);
      await api()
        .get(`/api/applications/${assignedAppId}`)
        .set(recruiter)
        .expect(404);
      await api()
        .get(`/api/resumes/${assignedResumeId}/file`)
        .set(recruiter)
        .expect(404);
    });
  });

  it('keeps signed-out visitors out of staff endpoints (401)', async () => {
    await api().get('/api/applications').expect(401);
    await api().get(`/api/resumes/${assignedResumeId}/file`).expect(401);
    await api().get(`/api/ai-screenings/${assignedAppId}`).expect(401);
    await api().get('/api/applications/mine').expect(401);
    await api().get('/api/users').expect(401);
  });
});
