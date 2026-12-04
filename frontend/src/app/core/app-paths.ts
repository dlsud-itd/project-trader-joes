/** Paths the app navigates to from code (guards, services, pages). */
export enum AppPath {
  LOGIN = '/login',
  DASHBOARD = '/dashboard',
  CAREERS = '/careers',
  APPLICANT_LOGIN = '/careers/login',
  APPLICANT_REGISTER = '/careers/register',
  MY_APPLICATIONS = '/careers/applications',
  /** The applicant's own account: name, email, password. */
  ACCOUNT = '/careers/account',
  /** A staff member's own account, inside the dashboard. */
  STAFF_ACCOUNT = '/account',
  TEAM = '/team',
  ACTIVITY = '/activity',
  APPLICATIONS = '/applications',
  POSTINGS = '/postings',
  FORGOT_PASSWORD = '/forgot-password',
  RESET_PASSWORD = '/reset-password',
  /** From the confirmation email; the API's VERIFY_EMAIL_PATH. */
  VERIFY_EMAIL = '/verify-email',
  PRIVACY = '/privacy',
}

/** Query value roleGuard adds when it sends someone to the dashboard. */
export const ACCESS_DENIED_FLAG = 1;
