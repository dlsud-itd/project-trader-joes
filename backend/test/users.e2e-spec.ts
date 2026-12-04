import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import 'dotenv/config';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { DB, type Database } from '../src/database/database.module.js';
import { jobAssignments, jobPostings, users } from '../src/database/schema.js';

/**
 * Editing, turning off, and deleting staff accounts (PATCH/DELETE
 * /api/users/:id). Runs against the database in backend/.env (seeded sample
 * accounts required). Accounts created here are deleted afterwards.
 * Run with: npm run test:e2e
 */
describe('Users (e2e)', () => {
  let app: INestApplication;
  let manager: { Authorization: string };
  let managerId: number;
  const created: number[] = [];

  const api = () => request(app.getHttpServer());
  const login = (email: string, password: string) =>
    api().post('/api/auth/login').send({ email, password });

  const createRecruiter = async (email: string) => {
    const { body } = await api()
      .post('/api/auth/register')
      .set(manager)
      .send({
        email,
        password: 'Password123',
        first_name: 'E2E',
        last_name: 'Recruiter',
        role: 'recruiter',
      })
      .expect(201);
    created.push(body.user.id);
    return body.user.id as number;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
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

    const { body } = await login('manager@talentflow.dev', 'Manager123!');
    manager = { Authorization: `Bearer ${body.token}` };
    managerId = body.user.id;
  });

  afterAll(async () => {
    if (created.length) {
      await app
        .get<Database>(DB)
        .delete(users)
        .where(inArray(users.id, created));
    }
    await app.close();
  });

  it('edits a name, role, and password', async () => {
    const id = await createRecruiter('e2e.users.edit@example.com');
    const { body } = await api()
      .patch(`/api/users/${id}`)
      .set(manager)
      .send({ first_name: 'Renamed', role: 'manager', password: 'NewPass123' })
      .expect(200);

    expect(body.user).toMatchObject({ first_name: 'Renamed', role: 'manager' });
    expect(body.user).not.toHaveProperty('password_hash');
    await login('e2e.users.edit@example.com', 'NewPass123').expect(200);
  });

  it('a password set by a manager ends their sessions', async () => {
    const id = await createRecruiter('e2e.users.reset@example.com');
    const { body } = await login('e2e.users.reset@example.com', 'Password123');
    const session = { Authorization: `Bearer ${body.token}` };
    await api().get('/api/auth/me').set(session).expect(200);

    await api()
      .patch(`/api/users/${id}`)
      .set(manager)
      .send({ password: 'NewPass123' })
      .expect(200);

    const res = await api().get('/api/auth/me').set(session).expect(401);
    expect(res.body.error).toContain('password was changed');
    expect(res.body.reason).toBe('password-changed');
  });

  it('takes a recruiter off their postings when made a manager', async () => {
    const id = await createRecruiter('e2e.users.promoted@example.com');
    const { body: made } = await api()
      .post('/api/job-postings')
      .set(manager)
      .send({
        title: 'E2E Promotion',
        department: 'IT',
        location: 'Cavite',
        description: 'Posting created by the users e2e test.',
        requirements: 'JavaScript',
        status: 'open',
      })
      .expect(201);
    const postingId = made.job_posting.id as number;
    const db = app.get<Database>(DB);
    try {
      await api()
        .post('/api/job-assignments')
        .set(manager)
        .send({ job_posting_id: postingId, user_id: id })
        .expect(201);

      await api()
        .patch(`/api/users/${id}`)
        .set(manager)
        .send({ role: 'manager' })
        .expect(200);

      const left = await db
        .select()
        .from(jobAssignments)
        .where(eq(jobAssignments.user_id, id));
      expect(left).toEqual([]);
    } finally {
      await db.delete(jobPostings).where(eq(jobPostings.id, postingId));
    }
  });

  it('turns an account off: no sign-in, and its session stops', async () => {
    const id = await createRecruiter('e2e.users.off@example.com');
    const { body } = await login('e2e.users.off@example.com', 'Password123');
    const session = { Authorization: `Bearer ${body.token}` };
    await api().get('/api/auth/me').set(session).expect(200);

    await api()
      .patch(`/api/users/${id}`)
      .set(manager)
      .send({ is_active: false })
      .expect(200);

    const res = await login('e2e.users.off@example.com', 'Password123');
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/turned off/);
    await api().get('/api/auth/me').set(session).expect(401);

    // Turning it back on lets them sign in again.
    await api()
      .patch(`/api/users/${id}`)
      .set(manager)
      .send({ is_active: true })
      .expect(200);
    await login('e2e.users.off@example.com', 'Password123').expect(200);
  });

  it("doesn't let managers turn off or demote themselves", async () => {
    await api()
      .patch(`/api/users/${managerId}`)
      .set(manager)
      .send({ is_active: false })
      .expect(400);
    await api()
      .patch(`/api/users/${managerId}`)
      .set(manager)
      .send({ role: 'recruiter' })
      .expect(400);
    await api().delete(`/api/users/${managerId}`).set(manager).expect(400);
  });

  it('deletes an account with no activity', async () => {
    const id = await createRecruiter('e2e.users.delete@example.com');
    await api().delete(`/api/users/${id}`).set(manager).expect(200);
    await api().patch(`/api/users/${id}`).set(manager).send({}).expect(404);
  });

  it('rejects a taken email (409)', async () => {
    const id = await createRecruiter('e2e.users.email@example.com');
    await api()
      .patch(`/api/users/${id}`)
      .set(manager)
      .send({ email: 'manager@talentflow.dev' })
      .expect(409);
  });
});
