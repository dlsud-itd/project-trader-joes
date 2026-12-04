# Applicant Login & Sign-up Test Matrix - Sprint 3

Tests `POST /api/auth/register-applicant` and the resulting `applicant` role. TC-ALOG cases are
covered by `backend/test/auth.e2e-spec.ts` (`npm run test:e2e -- auth`); TC-SVC cases by
`backend/src/auth/auth.service.spec.ts` (`npm test -- auth.service`). They can also be run by hand
at `http://localhost:3000/api/docs`. Results below are from the automated run on 2026-10-31
against a local database.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-ALOG-01 | Applicant self-registration | 1. POST email, password, first name, and last name to `/api/auth/register-applicant` with no token | HTTP 201 with user object, `role` is `applicant` | HTTP 201, `role` `applicant` | **Pass** |
| TC-ALOG-02 | Role in the request body is ignored | 1. Repeat TC-ALOG-01 but add `role: "manager"` to the body | Saved user still has `role` `applicant`; the sent role is ignored | `role` `applicant` regardless of the body | **Pass** |
| TC-ALOG-03 | Applicant can sign in after registering | 1. Register as in TC-ALOG-01<br>2. POST the same email and password to `/api/auth/login` | HTTP 200 with a token and `user.role` `applicant` | HTTP 200, `role` `applicant` | **Pass** |
| TC-ALOG-04 | Applicant blocked from the staff accounts list | 1. Sign in as an applicant<br>2. GET `/api/users` with the applicant's token | HTTP 403 Forbidden | HTTP 403 | **Pass** |
| TC-ALOG-05 | Applicant blocked from staff-only resume downloads | 1. Sign in as an applicant<br>2. GET `/api/resumes/1/file` with the applicant's token | HTTP 403 Forbidden | HTTP 403 | **Pass** |
| TC-ALOG-06 | Applicants excluded from the staff accounts list | 1. Sign in as a manager<br>2. GET `/api/users` | HTTP 200; no account in the list has `role` `applicant` | HTTP 200, no applicant accounts listed | **Pass** |
| TC-SVC-01 | Service always assigns the applicant role | 1. Call `AuthService.registerApplicant()` directly with no role in the input | `UsersService.create()` is called with `role: "applicant"` | Called with `role: "applicant"` | **Pass** |

## Notes

- Staff sign-up and sign-in (`POST /api/auth/register`, restricted to manager/recruiter) are
  unaffected by this feature; see `documents/sprint-1/auth-test-matrix.md`.
- Applicants can still apply for jobs without an account; registering is optional, not required.
- While building this feature, `GET /api/resumes/:id/file` was found to have no role check despite
  being documented as staff-only (it only had `@ApiBearerAuth()`, which is a documentation tag, not
  an access check). TC-ALOG-05 now covers this; the fix adds `@Roles('manager', 'recruiter')` to
  that route.
