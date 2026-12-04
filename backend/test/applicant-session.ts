import type { INestApplication } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { DB, type Database } from '../src/database/database.module.js';
import { users } from '../src/database/schema.js';

const PASSWORD = 'Applicant123';

/** Emails of the applicant accounts made by applicantAuth, to clean up. */
const created = new Set<string>();

/**
 * Signs in as an applicant with this email, making the account the first
 * time, with the email marked confirmed. Applying (POST /api/applications)
 * needs a signed-in applicant with a confirmed email, and the application
 * uses the account's email.
 */
export async function applicantAuth(
  app: INestApplication,
  email: string,
): Promise<{ Authorization: string }> {
  const api = () => request(app.getHttpServer());
  if (!created.has(email)) {
    await api()
      .post('/api/auth/register-applicant')
      .send({
        email,
        password: PASSWORD,
        first_name: 'E2E',
        last_name: 'Applicant',
        accepted_privacy: true,
      })
      // 409: left over from an interrupted run; signing in still works.
      .expect((res) => expect([201, 409]).toContain(res.status));
    created.add(email);
    // Applying needs a confirmed email; the tests can't click the link.
    await app
      .get<Database>(DB)
      .update(users)
      .set({ email_verified_at: new Date() })
      .where(eq(users.email, email));
  }
  const { body } = await api()
    .post('/api/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200);
  return { Authorization: `Bearer ${body.token}` };
}

/** Deletes the applicant accounts made in this test file. */
export async function removeApplicantAccounts(
  app: INestApplication,
): Promise<void> {
  if (!created.size) return;
  await app
    .get<Database>(DB)
    .delete(users)
    .where(inArray(users.email, [...created]));
  created.clear();
}
