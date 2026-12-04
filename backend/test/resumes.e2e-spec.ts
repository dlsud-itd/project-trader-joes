import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import 'dotenv/config';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { DB, type Database } from '../src/database/database.module.js';
import {
  applicantProfiles,
  applications,
  jobPostings,
  resumes,
} from '../src/database/schema.js';
import { applicantAuth, removeApplicantAccounts } from './applicant-session.js';
import {
  RESUME_MAX_BYTES,
  RESUME_MIME_TYPE,
} from '../src/resumes/resume-file.js';
import { ResumeStorage } from '../src/resumes/resume-storage.js';
import { buildPdf } from './resume-files.js';

/**
 * Appwrite switched off whatever backend/.env says. (ConfigService also
 * reads process.env, so an empty config alone would still pick up real
 * APPWRITE_* keys and upload test files to the live bucket.)
 */
class DatabaseOnlyStorage extends ResumeStorage {
  constructor() {
    super(new ConfigService({}));
  }

  override isEnabled(): boolean {
    return false;
  }
}

/**
 * Runs against the database in backend/.env (seeded sample accounts required).
 * Appwrite is switched off here, so files stay in the database; the
 * Appwrite path is in resume-storage.e2e-spec.ts.
 * The posting and applications created here are deleted afterwards.
 * Run with: npm run test:e2e
 */
const APPLICANT_EMAIL = 'e2e.resumes@example.com';

describe('Resumes (e2e)', () => {
  let app: INestApplication;
  let db: Database;
  let manager: { Authorization: string };
  let postingId: number;

  const pdf = Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n');
  const api = () => request(app.getHttpServer());

  /**
   * Creates an application straight in the database for the test
   * applicant, so these tests don't depend on the applications endpoint.
   * `token` is that applicant's sign-in, which uploads need.
   */
  const apply = async (email = APPLICANT_EMAIL) => {
    const [created] = await db
      .insert(applications)
      .values({ job_posting_id: postingId })
      .returning({ id: applications.id });
    await db.insert(applicantProfiles).values({
      application_id: created.id,
      full_name: 'E2E Applicant',
      email,
    });
    return {
      id: created.id,
      token: (await applicantAuth(app, email)).Authorization,
    };
  };

  const upload = (
    applicationId: number,
    token: string,
    file: Buffer,
    name = 'Juan CV.pdf',
  ) =>
    api()
      .post('/api/resumes')
      .field('application_id', String(applicationId))
      .set({ Authorization: token })
      .attach('file', file, name);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ResumeStorage)
      .useValue(new DatabaseOnlyStorage())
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

    const { body } = await api()
      .post('/api/auth/login')
      .send({ email: 'manager@talentflow.dev', password: 'Manager123!' });
    manager = { Authorization: `Bearer ${body.token}` };

    const created = await api()
      .post('/api/job-postings')
      .set(manager)
      .send({
        title: 'E2E Resume Uploads',
        department: 'IT',
        location: 'Cavite',
        description: 'Posting created by the resumes e2e test.',
        requirements: 'JavaScript',
      })
      .expect(201);
    postingId = created.body.job_posting.id;
  });

  afterAll(async () => {
    if (postingId) {
      // Resumes are removed with their application (cascade).
      await db
        .delete(applications)
        .where(eq(applications.job_posting_id, postingId));
      await db.delete(jobPostings).where(eq(jobPostings.id, postingId));
    }
    await removeApplicantAccounts(app);
    await app.close();
  });

  it('stores a PDF and lets staff download the same bytes', async () => {
    const { id, token } = await apply();
    const { body } = await upload(id, token, pdf).expect(201);

    expect(body.message).toBe('Resume uploaded successfully.');
    expect(body.resume).toMatchObject({
      application_id: id,
      file_name: 'Juan CV.pdf',
      mime_type: RESUME_MIME_TYPE,
      size_bytes: pdf.length,
      file_url: `/api/resumes/${body.resume.id}/file`,
    });
    expect(body.resume).not.toHaveProperty('data');

    const download = await api()
      .get(body.resume.file_url)
      .set(manager)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.headers['content-disposition']).toContain('Juan%20CV.pdf');
    expect(Buffer.compare(download.body as Buffer, pdf)).toBe(0);
  });

  it('keeps the file in the database when Appwrite is not set up', async () => {
    const { id, token } = await apply();
    const { body } = await upload(id, token, pdf).expect(201);
    const [row] = await db
      .select({ data: resumes.data, fileId: resumes.storage_file_id })
      .from(resumes)
      .where(eq(resumes.id, body.resume.id));
    expect(row.fileId).toBeNull();
    expect(Buffer.compare(row.data as Buffer, pdf)).toBe(0);
  });

  it('rejects a Word (.docx) file (400)', async () => {
    const { id, token } = await apply();
    const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const { body } = await upload(id, token, docx, 'Juan CV.docx').expect(400);
    expect(body.error).toBe('Upload a PDF file.');
  });

  /** The text saved for AI screening, read straight from the database. */
  const extractedText = async (resumeId: number) => {
    const [row] = await db
      .select({ extracted_text: resumes.extracted_text })
      .from(resumes)
      .where(eq(resumes.id, resumeId));
    return row.extracted_text;
  };

  it('reads the text of an uploaded PDF for screening', async () => {
    const { id, token } = await apply();
    const file = buildPdf(['Juan Dela Cruz', 'SKILLS: JavaScript']);
    const { body } = await upload(id, token, file).expect(201);
    expect(body.resume).not.toHaveProperty('extracted_text');
    expect(await extractedText(body.resume.id)).toBe(
      'Juan Dela Cruz\nSKILLS: JavaScript',
    );
  });

  it('still accepts a file whose text cannot be read', async () => {
    const { id, token } = await apply();
    const { body } = await upload(id, token, pdf).expect(201);
    expect(await extractedText(body.resume.id)).toBeNull();
  });

  it('keeps downloads behind sign-in (401)', async () => {
    const { id, token } = await apply();
    const { body } = await upload(id, token, pdf).expect(201);
    await api().get(body.resume.file_url).expect(401);
  });

  it('allows only one resume per application (409)', async () => {
    const { id, token } = await apply();
    await upload(id, token, pdf).expect(201);
    await upload(id, token, pdf).expect(409);
  });

  it("refuses a resume for someone else's application (404)", async () => {
    const mine = await apply();
    const theirs = await apply('e2e.resumes.other@example.com');
    await upload(theirs.id, mine.token, pdf).expect(404);
  });

  it('needs a signed-in applicant (401)', async () => {
    const { id } = await apply();
    await api()
      .post('/api/resumes')
      .field('application_id', String(id))
      .attach('file', pdf, 'cv.pdf')
      .expect(401);
  });

  it('rejects files that only pretend to be a PDF (400)', async () => {
    const { id, token } = await apply();
    const { body } = await upload(
      id,
      token,
      Buffer.from('just some text'),
      'resume.pdf',
    ).expect(400);
    expect(body.error).toBe('Upload a PDF file.');
  });

  it('rejects a request without a file (400)', async () => {
    const { id, token } = await apply();
    const { body } = await api()
      .post('/api/resumes')
      .field('application_id', String(id))
      .set({ Authorization: token })
      .expect(400);
    expect(body.error).toBe('Invalid or missing resume document.');
  });

  it('returns 404 for an unknown resume id', async () => {
    const unknownResumeId = 999_999;
    const { body } = await api()
      .get(`/api/resumes/${unknownResumeId}/file`)
      .set(manager)
      .expect(404);
    expect(body.error).toBe('Resume not found.');
  });

  it('rejects files over 5 MB (413)', async () => {
    const { id, token } = await apply();
    const big = Buffer.concat([pdf, Buffer.alloc(RESUME_MAX_BYTES)]);
    await upload(id, token, big).expect(413);
  });
});
