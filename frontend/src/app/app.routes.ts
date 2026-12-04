import { Routes } from '@angular/router';
import { AppPath } from './core/app-paths';
import {
  applicantGuard,
  authGuard,
  guestGuard,
  homeGuard,
  roleGuard,
  staffGuard,
} from './core/auth/auth.guards';
import { UserRole } from './core/auth/auth.models';
import { unsavedChangesGuard } from './core/job-postings';
import { BOARD_VIEW_QUERY } from './pages/applications/applications-view';

/** Where the old /pipeline link now goes. */
const BOARD_VIEW_URL = `${AppPath.APPLICATIONS}?${BOARD_VIEW_QUERY}`;

export const routes: Routes = [
  {
    // The bare address: staff to the dashboard, everyone else to careers.
    path: '',
    pathMatch: 'full',
    canActivate: [homeGuard],
    children: [],
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Sign in · TalentFlow',
    loadComponent: () => import('./pages/login/login').then((m) => m.Login),
  },
  {
    // Applicant sign in and sign up: full screen, like staff /login, so they
    // sit outside the careers header and footer. Listed before 'careers' so
    // these paths aren't read as a career-detail id.
    path: 'careers/login',
    canActivate: [guestGuard],
    title: 'Sign in · TalentFlow',
    loadComponent: () =>
      import('./pages/applicant-login/applicant-login').then(
        (m) => m.ApplicantLogin,
      ),
  },
  {
    path: 'careers/register',
    canActivate: [guestGuard],
    title: 'Create account · TalentFlow',
    loadComponent: () =>
      import('./pages/applicant-register/applicant-register').then(
        (m) => m.ApplicantRegister,
      ),
  },
  {
    // For staff and applicants alike; no sign-in needed.
    path: 'forgot-password',
    title: 'Forgot password · TalentFlow',
    loadComponent: () =>
      import('./pages/password/forgot-password').then((m) => m.ForgotPassword),
  },
  {
    // Opened from the reset email.
    path: 'reset-password',
    title: 'Choose a new password · TalentFlow',
    loadComponent: () =>
      import('./pages/password/reset-password').then((m) => m.ResetPassword),
  },
  {
    // Opened from the confirmation email sent at sign-up.
    path: 'verify-email',
    title: 'Confirm your email · TalentFlow',
    loadComponent: () =>
      import('./pages/password/confirm-email').then((m) => m.ConfirmEmail),
  },
  {
    path: 'privacy',
    title: 'Privacy notice · TalentFlow',
    loadComponent: () =>
      import('./pages/privacy/privacy').then((m) => m.Privacy),
  },
  {
    // Public pages for applicants. No sign-in needed.
    path: 'careers',
    loadComponent: () =>
      import('./layout/public-shell').then((m) => m.PublicShell),
    children: [
      {
        path: '',
        title: 'Careers · TalentFlow',
        loadComponent: () =>
          import('./pages/careers/careers').then((m) => m.Careers),
      },
      {
        // The applicant's own applications. Also listed before ':id'.
        path: 'applications',
        canActivate: [applicantGuard],
        title: 'My applications · TalentFlow',
        loadComponent: () =>
          import('./pages/my-applications/my-applications').then(
            (m) => m.MyApplications,
          ),
      },
      {
        // The applicant's own account. Also listed before ':id'.
        path: 'account',
        canActivate: [applicantGuard],
        title: 'Your account · TalentFlow',
        loadComponent: () =>
          import('./pages/account/account').then((m) => m.Account),
      },
      {
        path: ':id',
        title: 'Careers · TalentFlow',
        loadComponent: () =>
          import('./pages/career-detail/career-detail').then(
            (m) => m.CareerDetail,
          ),
      },
    ],
  },
  {
    // Everything inside the shell requires a signed-in staff member
    // (manager or recruiter).
    path: '',
    canActivate: [authGuard, staffGuard],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      {
        path: 'dashboard',
        title: 'Dashboard · TalentFlow',
        loadComponent: () =>
          import('./pages/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'postings',
        title: 'Job postings · TalentFlow',
        loadComponent: () =>
          import('./pages/postings/postings').then((m) => m.Postings),
      },
      {
        path: 'postings/new',
        title: 'New job posting · TalentFlow',
        canActivate: [roleGuard(UserRole.MANAGER)],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () =>
          import('./pages/posting-form/posting-form').then(
            (m) => m.PostingForm,
          ),
      },
      {
        path: 'postings/:id/edit',
        title: 'Edit job posting · TalentFlow',
        canActivate: [roleGuard(UserRole.MANAGER)],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () =>
          import('./pages/posting-form/posting-form').then(
            (m) => m.PostingForm,
          ),
      },
      {
        path: 'applications',
        title: 'Applications · TalentFlow',
        loadComponent: () =>
          import('./pages/applications/applications').then(
            (m) => m.Applications,
          ),
      },
      {
        // The pipeline board is now the Board view of Applications.
        path: 'pipeline',
        redirectTo: BOARD_VIEW_URL,
      },
      {
        path: 'applications/:id',
        title: 'Applicant · TalentFlow',
        loadComponent: () =>
          import('./pages/applicant-profile/applicant-profile').then(
            (m) => m.ApplicantProfile,
          ),
      },
      {
        path: 'account',
        title: 'Your account · TalentFlow',
        loadComponent: () =>
          import('./pages/account/account').then((m) => m.Account),
      },
      {
        path: 'team',
        title: 'Team accounts · TalentFlow',
        canActivate: [roleGuard(UserRole.MANAGER)],
        loadComponent: () => import('./pages/team/team').then((m) => m.Team),
      },
      {
        path: 'activity',
        title: 'Activity log · TalentFlow',
        canActivate: [roleGuard(UserRole.MANAGER)],
        loadComponent: () =>
          import('./pages/audit-log/audit-log').then((m) => m.AuditLog),
      },
    ],
  },
  {
    // Apply form: applicants sign in first (visitors go to sign in and come
    // back here). Kept apart from the careers routes above, so the two can
    // be added in either order.
    path: 'careers/:id/apply',
    canActivate: [applicantGuard],
    loadComponent: () =>
      import('./layout/public-shell').then((m) => m.PublicShell),
    children: [
      {
        path: '',
        title: 'Apply · TalentFlow',
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () => import('./pages/apply/apply').then((m) => m.Apply),
      },
    ],
  },
  {
    path: '**',
    title: 'Page not found · TalentFlow',
    loadComponent: () =>
      import('./pages/not-found/not-found').then((m) => m.NotFound),
  },
];
