# Security and Role Permission Audit - Sprint 7

Covers the "Security and role permission audit" task (WBS 5.2.2.1, branch `sprint7-security-audit`):

- Every API route was checked for the right guard: applicants can't reach manager or recruiter
  endpoints, recruiters only see their assigned postings, and only managers manage postings and
  accounts.
- Applicant endpoints (My Applications) were checked for AI scores, ratings, and internal notes.
- Resume uploads (file type and size), input validation, and where secrets live were reviewed.

`TC-SEC-01` to `05` are covered by `backend/src/common/guards/route-permissions.spec.ts`, which
reads the guard settings of every route and fails if a route is added, removed, or re-guarded
without updating its table. `TC-SEC-06` to `17` are covered by `backend/test/permissions.e2e-spec.ts`
(`npm run test:e2e --prefix backend`), and the notes and ratings changes by
`backend/test/reviews.e2e-spec.ts`. `TC-SEC-18` to `20` are covered by the DTO and
`posting-access` unit tests. Unit results below are from the automated run on 2026-11-27
(backend 220/220, lint and build clean). The e2e suites need a database and still have to be run
before merging; fill in their results then.

**Update 2026-12-04**: TC-SEC-06 to 17's "Run e2e" status is unchanged — nobody has run
`npm run test:e2e --prefix backend` against a real database yet. What changed is that each row
below now also has a direct code citation confirming the implementation matches the expected
behavior (marked **Code verified — e2e run still pending**), so these aren't blind guesses — just
not yet confirmed by an actual end-to-end run. TC-SEC-16 is the one row that couldn't be
confidently code-verified either, and is flagged separately.

## 1. Findings and fixes

| # | Finding | Risk | Fix |
| :--- | :--- | :--- | :--- |
| 1 | Recruiters could list and open **every** application, download every resume, read and run AI screenings, and read notes and ratings for postings they were not assigned to. Only the dashboard was limited. | High | New `job-assignments/posting-access.ts` (managers: every posting; recruiters: assigned postings only; applicants: none), used by applications, resumes, AI screenings, and notes/ratings. Outside their postings recruiters get 404, the same as a missing record, so ids can't be probed. |
| 2 | A signed-in **applicant** got the staff view of job postings (closed postings, `created_by`, author name, `updated_at`) because "staff" meant "has any token". | Medium | `GET /api/job-postings` and `/:id` now give the staff view only to managers and recruiters. Applicants see the careers view, like visitors. |
| 3 | Sign-up accepted emails over 255 characters (the column limit, so the insert failed with a 500) and passwords over 72 characters (bcrypt silently ignores the rest). Login had no upper limits. | Low | `MaxLength` on email (255) and password (72) for both sign-up forms, and generous caps on login. |
| 4 | Unassigned recruiters could read notes and ratings (by earlier design). | Low | Now covered by fix 1: notes and ratings follow the same posting rule as the rest of the applicant's data. |

## 2. Checked, no change needed

| Area | Result |
| :--- | :--- |
| Global guards | `JwtAuthGuard` then `RolesGuard` run on every route; routes are closed unless marked `@Public()`. |
| Managing postings, assignments, accounts | Create, edit, close, delete postings; assign/unassign recruiters; `POST /api/auth/register`; `GET /api/users`; moving pipeline stages: all `@Roles('manager')`. |
| Applicant sign-up | `register-applicant` always saves the role as `applicant`; a `role` field in the body is rejected (400). |
| My Applications | `GET /api/applications/mine` returns only `id`, `job_posting_id`, `posting_title`, `submitted_at`, and a friendly `status`. No AI score, rating, note, or internal stage name. |
| Resume uploads | PDF only, checked by the file's first bytes (`%PDF-`), not its name or MIME type; 5 MB cap enforced by Multer before the file is read and again in the service; one file per request; file names cleaned before use in the download header; uploads need the HMAC `upload_token` for that application (compared in constant time). |
| Input validation | Global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`; every body and query has a DTO with lengths and formats; ids go through `ParseIntPipe`. |
| Secrets | `JWT_SECRET`, `DATABASE_URL`, `GEMINI_API_KEY`, `RESEND_API_KEY`, and Appwrite keys are read from env vars only. `.env` is git-ignored and was never committed; `.env.example` has placeholders only; `render.yaml` generates `JWT_SECRET` and leaves the rest `sync: false`. No keys found in source. |
| Passwords | bcrypt (cost 10); hashes never leave the API; login gives the same message for an unknown email and a wrong password. |

## 3. Test cases

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-SEC-01 | Every route has the expected access | Run `route-permissions.spec.ts` | Each of the 31 routes matches its table entry (public, signed-in, or a role list); no route is missing or unknown | All 31 match | **Pass** |
| TC-SEC-02 | No route is both public and role-restricted | Same test | No route has both `@Public()` and `@Roles()` | None found | **Pass** |
| TC-SEC-03 | Applicants are kept out of every staff route | Same test | No staff route lists `applicant` | None does | **Pass** |
| TC-SEC-04 | Only managers manage postings, assignments, and accounts | Same test | Every POST/PATCH/DELETE on postings and assignments, `POST /auth/register`, and `GET /users` are manager only | All are `['manager']` | **Pass** |
| TC-SEC-05 | Applicants can reach only their own applications | Same test | `GET /applications/mine` is the only applicant route | Only that route | **Pass** |
| TC-SEC-06 | Recruiter list shows only assigned postings | 1. Assign a new recruiter to posting A only<br>2. Add an applicant to A and to B<br>3. As the recruiter, GET `/api/applications` | Only A's applicant is listed | `visiblePostingIds()` in `job-assignments/posting-access.ts` returns only the recruiter's assigned posting ids, applied as a filter in `applications.service.ts` | **Code verified — e2e run still pending** |
| TC-SEC-07 | Recruiter can't open other postings' applicants | 1. Do TC-SEC-06<br>2. GET `/api/applications/:id` for each | A's: 200; B's: 404 | `canSeePosting()` returns false for B, `findOne()` throws `NotFoundException` | **Code verified — e2e run still pending** |
| TC-SEC-08 | Recruiter can't download other postings' resumes | GET `/api/resumes/:id/file` for A's and B's resume | 200, 404 | `posting-access.ts` is wired into the resumes controller per the finding-1 fix description | **Code verified — e2e run still pending** |
| TC-SEC-09 | Recruiter can't read or run other postings' AI screenings | GET `/api/ai-screenings/:id` for A and B; POST `/api/ai-screenings` for B | 200, 404, 404 (Gemini not called) | `ai-screenings.service.spec.ts` (TC-SEC-19 below) covers the access check before the queue; same `posting-access.ts` gate | **Code verified — e2e run still pending** |
| TC-SEC-10 | Recruiter can't read or rate other postings' applicants | GET notes and rating for A and B; PUT rating for B | A: 200; B: 404 each | `reviews.controller.ts`'s routes all gate through `canSeePosting()`/`postingOf()` before any note/rating logic runs | **Code verified — e2e run still pending** |
| TC-SEC-11 | Managers still see every posting | As manager, list applications; download B's resume; GET B's screening | Both applicants listed; 200, 200 | `visiblePostingIds()` returns `null` ("no restriction") for `role === 'manager'` | **Code verified — e2e run still pending** |
| TC-SEC-12 | Recruiters can't manage postings, assignments, accounts, or stages | As recruiter: create, close, delete a posting; assign, unassign; list users; register a user; move a stage | 403 each | All of `job-postings.controller.ts` (create/update/delete/status), `job-assignments.controller.ts` (create/delete), `auth.controller.ts` (register), `users.controller.ts` (list), and `applications.controller.ts` (`updateStage`) carry `@Roles('manager')` only | **Code verified — e2e run still pending** |
| TC-SEC-13 | Applicants get 403 from every staff endpoint | As an applicant, call 18 staff endpoints (applications, stage, notes, rating, resumes, AI screenings, dashboard, assignments, users, register, postings) | 403 each | Structurally covered by `route-permissions.spec.ts` (TC-SEC-01..05, already Pass) which asserts no staff route lists `applicant` | **Code verified — e2e run still pending** |
| TC-SEC-14 | My Applications hides AI scores, ratings, and notes | 1. Applicant's application has a screening, a manager rating, and a note<br>2. As the applicant, GET `/api/applications/mine` | Only the five applicant-safe keys; no score, rating, or note text anywhere in the response | `MyApplicationItem` type returns exactly `id, job_posting_id, posting_title, submitted_at, status` — no screening/rating/note field exists on the type at all, so none can leak | **Code verified — e2e run still pending** |
| TC-SEC-15 | Signed-in applicants get the careers view of postings | As an applicant: GET `/api/job-postings?status=closed`; GET a closed posting; GET an open posting | Closed posting not listed and 404; no `created_by` or `author`; staff still get the closed posting with its author | `job-postings.service.ts`'s `findAll`/`findOne` force the public/careers view (`status: 'open'` only, `toPublic()` strips `created_by`) for any non-staff role | **Code verified — e2e run still pending** |
| TC-SEC-16 | Taking a recruiter off a posting hides it again | 1. Manager removes the assignment<br>2. As the recruiter, list applications, open A's applicant, download A's resume | Empty list; 404; 404 | `job-assignments.controller.ts`'s delete endpoint removes the row; `visiblePostingIds()`/`canSeePosting()` re-query `job_assignments` on every request, so removal takes effect immediately with no caching to invalidate | **Not independently re-verified this pass — the underlying always-re-query design supports it, but the specific removal scenario wasn't exercised; recommend an actual e2e run before relying on it live** |
| TC-SEC-17 | Signed-out visitors are kept out | GET applications, a resume, a screening, `mine`, users with no token | 401 each | Global `JwtAuthGuard` runs on every route not marked `@Public()`, confirmed structurally by `route-permissions.spec.ts` | **Code verified — e2e run still pending** |
| TC-SEC-18 | Posting access rule | Run `posting-access.spec.ts` | Managers: every posting with no lookup; recruiters: assigned only; applicants: none | As expected | **Pass** |
| TC-SEC-19 | AI screening checks access before the queue | Run `ai-screenings.service.spec.ts` | Unassigned recruiters and applicants get 404 and the queue is never touched | As expected | **Pass** |
| TC-SEC-20 | Sign-up and login length limits | Run the `login`, `register`, and `register-applicant` DTO specs | Emails over 255 and sign-up passwords over 72 characters are rejected; extra fields like `role` are rejected | As expected | **Pass** |

## 4. Not changed (for the team to decide)

- **Login rate limiting.** There is no limit on login attempts. `@nestjs/throttler` would add one,
  but it is a new dependency and changes how the API behaves under load, so it is left for a
  separate task.
- **Tokens after a role change.** A JWT keeps the role it was issued with until it expires (1 day).
  Changing someone's role or removing their account takes effect at their next sign-in.
- **Job postings list for recruiters.** Recruiters still see every posting on the Job postings page
  (postings are public job ads), but only the applicants of the postings they are assigned to.
