import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ActivityController } from '../../activity/activity.controller.js';
import { AiScreeningsController } from '../../ai-screenings/ai-screenings.controller.js';
import { ApplicationsController } from '../../applications/applications.controller.js';
import { AuthController } from '../../auth/auth.controller.js';
import { DashboardController } from '../../dashboard/dashboard.controller.js';
import { HealthController } from '../../health/health.controller.js';
import { InterviewsController } from '../../interviews/interviews.controller.js';
import { OfferRecommendationsController } from '../../applications/offer-recommendations.controller.js';
import { JobAssignmentsController } from '../../job-assignments/job-assignments.controller.js';
import { JobPostingsController } from '../../job-postings/job-postings.controller.js';
import { ResumesController } from '../../resumes/resumes.controller.js';
import { ReviewsController } from '../../reviews/reviews.controller.js';
import { UsersController } from '../../users/users.controller.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';

/**
 * Security audit (WBS 5.2.2.1): who can reach every API route.
 *
 * - `public`: no sign-in needed
 * - `signed-in`: any signed-in user, applicants included
 * - a list of roles: only those roles (others get 403)
 *
 * Adding, removing, or re-guarding a route makes this test fail until the
 * table below is updated, so every access change is a deliberate one.
 * Recruiters are further limited to their assigned postings inside the
 * services; the e2e tests cover that.
 */
const EXPECTED: Record<string, 'public' | 'signed-in' | string[]> = {
  'POST /auth/login': 'public',
  'POST /auth/register': ['manager'],
  'POST /auth/register-applicant': 'public',
  'GET /auth/me': 'signed-in',
  'PATCH /auth/me': 'signed-in',
  'POST /auth/forgot-password': 'public',
  'POST /auth/reset-password': 'public',
  'POST /auth/change-password': 'signed-in',
  'POST /auth/confirm-email': 'public',
  'POST /auth/resend-confirmation': 'signed-in',

  'GET /health': 'public',

  'GET /activity': ['manager'],
  'GET /activity/export': ['manager'],

  'GET /users': ['manager'],
  'PATCH /users/:id': ['manager'],
  'DELETE /users/:id': ['manager'],

  'GET /job-postings': 'public',
  'GET /job-postings/:id': 'public',
  'POST /job-postings': ['manager'],
  'PATCH /job-postings/:id': ['manager'],
  'DELETE /job-postings/:id': ['manager'],
  'PATCH /job-postings/:id/status': ['manager'],

  'GET /job-assignments': ['manager', 'recruiter'],
  'POST /job-assignments': ['manager'],
  'DELETE /job-assignments/:id': ['manager'],

  // Applicants sign in to apply (their account email is used).
  'POST /applications': ['applicant'],
  'GET /applications': ['manager', 'recruiter'],
  'GET /applications/mine': ['applicant'],
  'POST /applications/:id/offer/accept': ['applicant'],
  'POST /applications/:id/contact': ['applicant'],
  'POST /applications/:id/offer/decline': ['applicant'],
  'GET /applications/:id': ['manager', 'recruiter'],
  // Recruiters only on assigned postings (checked in the service).
  'PATCH /applications/:id/stage': ['manager', 'recruiter'],
  'POST /applications/bulk-stage': ['manager'],
  'GET /applications/:id/activity': ['manager', 'recruiter'],
  'GET /applications/:id/interviews': ['manager', 'recruiter'],
  'GET /applications/:id/offer-recommendation': ['manager', 'recruiter'],
  'POST /applications/:id/offer-recommendation': ['recruiter'],
  'DELETE /applications/:id/offer-recommendation': ['recruiter'],
  'POST /applications/:id/offer-recommendation/approve': ['manager'],
  'POST /applications/:id/offer-recommendation/decline': ['manager'],
  'POST /applications/:id/interviews': ['manager', 'recruiter'],
  'PATCH /applications/:id/interviews/:interviewId': ['manager', 'recruiter'],
  'DELETE /applications/:id/interviews/:interviewId': ['manager', 'recruiter'],

  'GET /applications/:id/notes': ['manager', 'recruiter'],
  'POST /applications/:id/notes': ['manager', 'recruiter'],
  'DELETE /applications/:id/notes/:noteId': ['manager', 'recruiter'],
  'GET /applications/:id/rating': ['manager', 'recruiter'],
  'PUT /applications/:id/rating': ['manager', 'recruiter'],
  'DELETE /applications/:id/rating': ['manager', 'recruiter'],

  // Only to their own applications (checked in the service).
  'POST /resumes': ['applicant'],
  'GET /resumes/:id/file': ['manager', 'recruiter'],

  'POST /ai-screenings': ['manager', 'recruiter'],
  'POST /ai-screenings/rescore': ['manager'],
  'GET /ai-screenings/:applicationId': ['manager', 'recruiter'],

  'GET /dashboard': ['manager', 'recruiter'],
};

const CONTROLLERS = [
  ActivityController,
  AiScreeningsController,
  ApplicationsController,
  AuthController,
  DashboardController,
  HealthController,
  JobAssignmentsController,
  JobPostingsController,
  ResumesController,
  ReviewsController,
  UsersController,
  InterviewsController,
  OfferRecommendationsController,
];

const joinPath = (...parts: string[]) =>
  '/' +
  parts
    .flatMap((part) => part.split('/'))
    .filter(Boolean)
    .join('/');

/** Reads every route and its guard metadata, the way the global guards do. */
function actualRoutes(): Record<string, 'public' | 'signed-in' | string[]> {
  const routes: Record<string, 'public' | 'signed-in' | string[]> = {};
  for (const controller of CONTROLLERS) {
    const base = Reflect.getMetadata(PATH_METADATA, controller) as string;
    const proto = controller.prototype as unknown as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (name === 'constructor' || typeof handler !== 'function') continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as
        RequestMethod | undefined;
      if (method === undefined) continue;

      const path = Reflect.getMetadata(PATH_METADATA, handler) as string;
      const key = `${RequestMethod[method]} ${joinPath(base, path)}`;
      const isPublic =
        Reflect.getMetadata(IS_PUBLIC_KEY, handler) ??
        Reflect.getMetadata(IS_PUBLIC_KEY, controller);
      const roles =
        (Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined) ??
        (Reflect.getMetadata(ROLES_KEY, controller) as string[] | undefined);

      expect(
        isPublic && roles?.length,
        `${key} is both @Public() and @Roles()`,
      ).toBeFalsy();
      routes[key] = isPublic
        ? 'public'
        : roles?.length
          ? [...roles].sort()
          : 'signed-in';
    }
  }
  return routes;
}

describe('Route permissions (security audit)', () => {
  const routes = actualRoutes();

  it('covers every route, with no unknown or missing ones', () => {
    expect(Object.keys(routes).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it.each(Object.entries(EXPECTED))('%s is %j', (route, access) => {
    expect(routes[route]).toEqual(
      Array.isArray(access) ? [...access].sort() : access,
    );
  });

  it('keeps applicants out of every staff route', () => {
    const staffOnly = Object.entries(routes).filter(
      ([, access]) => Array.isArray(access) && !access.includes('applicant'),
    );
    expect(staffOnly.length).toBeGreaterThan(0);
    for (const [route, access] of staffOnly) {
      expect(access, route).not.toContain('applicant');
    }
  });

  it('lets only managers manage postings, assignments, and accounts', () => {
    const managing = Object.keys(EXPECTED).filter((route) =>
      /^(POST|PATCH|DELETE) \/(job-postings|job-assignments|auth\/register$)/.test(
        route,
      ),
    );
    expect(managing.length).toBeGreaterThanOrEqual(6);
    for (const route of [...managing, 'GET /users']) {
      expect(routes[route], route).toEqual(['manager']);
    }
  });

  it('gives applicants only applying, their own applications, resumes, and offers', () => {
    const applicantRoutes = Object.entries(routes)
      .filter(
        ([, access]) => Array.isArray(access) && access.includes('applicant'),
      )
      .map(([route]) => route)
      .sort();
    expect(applicantRoutes).toEqual([
      'GET /applications/mine',
      'POST /applications',
      'POST /applications/:id/contact',
      'POST /applications/:id/offer/accept',
      'POST /applications/:id/offer/decline',
      'POST /resumes',
    ]);
  });
});
