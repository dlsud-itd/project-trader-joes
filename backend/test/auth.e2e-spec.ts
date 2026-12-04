import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import 'dotenv/config';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { SIGN_UP_MESSAGE } from '../src/auth/auth.controller.js';

/**
 * Runs against the database in backend/.env.
 * Seed it with `npm run db:seed`.
 * Run with: npm run test:e2e
 */
type Credentials = { email: string; password: string };

const MANAGER: Credentials = {
  email: 'manager@talentflow.dev',
  password: 'Manager123!',
};
const RECRUITER: Credentials = {
  email: 'recruiter@talentflow.dev',
  password: 'Recruiter123!',
};
const APPLICANT: Credentials = {
  email: 'applicant@talentflow.dev',
  password: 'Applicant123!',
};

describe('Auth (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const login = (credentials: Credentials) =>
    request(app.getHttpServer()).post('/api/auth/login').send(credentials);

  it('GET /api/health reports the database is up', () =>
    request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect((res) => expect(res.body.database).toBe('up')));

  it('logs in with valid credentials', async () => {
    const res = await login(MANAGER).expect(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.role).toBe('manager');
  });

  it('rejects invalid credentials with 401', async () => {
    const res = await login({ ...MANAGER, password: 'wrong' }).expect(401);
    expect(res.body).toEqual({ error: 'Invalid email or password' });
  });

  it('pauses sign-in after 5 wrong passwords for one email (429)', async () => {
    const guessed = {
      email: `e2e.throttle.${Date.now()}@example.com`,
      password: 'wrong',
    };
    for (let i = 0; i < 5; i++) await login(guessed).expect(401);
    const res = await login(guessed).expect(429);
    expect(res.body.error).toMatch(/^Too many sign-in attempts/);
    // Other accounts are not affected.
    await login(MANAGER).expect(200);
  });

  it('blocks /api/auth/me without a token', () =>
    request(app.getHttpServer()).get('/api/auth/me').expect(401));

  it('lets a recruiter read /api/auth/me but not register users', async () => {
    const { body } = await login(RECRUITER);
    const auth = { Authorization: `Bearer ${body.token}` };

    await request(app.getHttpServer())
      .get('/api/auth/me')
      .set(auth)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .set(auth)
      .send({
        email: 'new@talentflow.dev',
        password: 'Password123',
        first_name: 'New',
        last_name: 'User',
        role: 'recruiter',
      })
      .expect(403);
  });

  it('validates the register body for managers', async () => {
    const { body } = await login(MANAGER);
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .set({ Authorization: `Bearer ${body.token}` })
      .send({ email: 'not-an-email', password: 'short', role: 'admin' })
      .expect(400);
    expect(res.body.details).toEqual(expect.any(Array));
  });

  it('registers a user and rejects duplicate emails', async () => {
    const { body } = await login(MANAGER);
    const auth = { Authorization: `Bearer ${body.token}` };
    const uniqueEmail = `staff_${Date.now()}@talentflow.dev`;
    const payload = {
      email: uniqueEmail,
      password: 'Password123!',
      first_name: 'Test',
      last_name: 'User',
      role: 'recruiter',
    };

    // 1. Manager registers a user successfully (201)
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .set(auth)
      .send(payload)
      .expect(201);

    expect(res.body.user).toHaveProperty('email', uniqueEmail);

    // 2. Attempting to register with the exact same email gives 409 Conflict
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .set(auth)
      .send(payload)
      .expect(409);
  });

  it('lets an applicant self-register, ignoring any role sent', async () => {
    const uniqueEmail = `applicant_${Date.now()}@talentflow.dev`;

    const res = await request(app.getHttpServer())
      .post('/api/auth/register-applicant')
      .send({
        email: uniqueEmail,
        password: 'Password123!',
        first_name: 'Test',
        last_name: 'Applicant',
        accepted_privacy: true,
        role: 'manager', // must be ignored
      })
      .expect(201);
    // No account details come back, so a used email looks the same.
    expect(res.body).toEqual({ message: SIGN_UP_MESSAGE });

    const { body } = await login({
      email: uniqueEmail,
      password: 'Password123!',
    }).expect(200);
    expect(body.user.role).toBe('applicant');
  });

  it('answers sign-up the same when the email already has an account', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/register-applicant')
      .send({
        email: MANAGER.email,
        password: 'Password123!',
        first_name: 'Not',
        last_name: 'Them',
        accepted_privacy: true,
      })
      .expect(201);
    expect(res.body).toEqual({ message: SIGN_UP_MESSAGE });
    // And the account is untouched.
    await login(MANAGER).expect(200);
  });

  it('keeps a signed-in applicant out of staff-only endpoints', async () => {
    const { body } = await login(APPLICANT);
    const auth = { Authorization: `Bearer ${body.token}` };

    await request(app.getHttpServer()).get('/api/users').set(auth).expect(403);
    await request(app.getHttpServer())
      .get('/api/resumes/1/file')
      .set(auth)
      .expect(403);
  });

  it('excludes applicants from the staff accounts list', async () => {
    const { body } = await login(MANAGER);
    const res = await request(app.getHttpServer())
      .get('/api/users')
      .set({ Authorization: `Bearer ${body.token}` })
      .expect(200);

    expect(res.body.some((u: { role: string }) => u.role === 'applicant')).toBe(
      false,
    );
  });
});
