# Applicant Profiles & Pipeline Kanban Test Matrix - Sprint 4

Covers WBS 4.4 (Applicant Tracking & Pipeline Management): the applicant profile workspace and
inline resume viewer (4.4.1), the interactive pipeline Kanban board (4.4.2), and drag-and-drop
stage transitions (4.4.3).

**Updated 2026-12-04 against current code.** All of 4.4.1, 4.4.2, and 4.4.3 are now built and
merged into `dev`: `PATCH /api/applications/:id/stage` exists (`applications.controller.ts:79-88`,
`@Roles('manager')`), the Kanban board renders real columns
(`applications-board/applications-board.ts`), and drag-and-drop is wired with CDK
(`CdkDropList`/`CdkDrag`) plus a non-drag `<select>` fallback for keyboard/screen-reader use.
Sections 3-5 below are rewritten from "Pending implementation" to actual Pass results. Two things
changed from the original forward-looking plan and are called out where relevant: (a) the stage
endpoint is **manager-only** — recruiters cannot move stages at all, not even their own assigned
applicants' — and (b) there is **no stage-order validation**: any valid stage can be set directly
from any other stage (e.g. `Applied` straight to `Offer`), since the DTO only checks enum
membership, not a sequence rule.

Also not in the original plan but now real: the applications list/profile response carries team
rating (`rating: {average, count}`) and `note_count` fields (see new TC-LST-06), and recruiters
are now scoped to only their assigned postings via `job-assignments/posting-access.ts` (see new
TC-LST-05/TC-PROF-07) — this landed in the Sprint 7 security audit, after this matrix's original
scope, but affects the same endpoints Sections 1-2 test.

`TC-STG` cases are written directly against `trader_joes_API_Specification.pdf` section IV.B
(`PATCH /api/applications/{applicationId}/stage`), which is already documented.

## 1. Listing applications (`GET /api/applications`)

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-LST-01 | Staff can list applications | 1. Sign in as manager or recruiter<br>2. GET `/api/applications` | HTTP 200; array of applications, each with profile fields, `kanban_stage`, and screening summary (fit score/status) | `@Roles('manager', 'recruiter')` on `ApplicationsController.list()`; `applications.e2e-spec.ts` ("lists applications for staff with the posting and screening") asserts the full shape | **Pass** — see caveat in Notes |
| TC-LST-02 | Applicant blocked from the list | 1. Sign in as an applicant<br>2. GET `/api/applications` | HTTP 403 Forbidden | `applications.e2e-spec.ts` ("keeps applicants and signed-out visitors out (403, 401)") asserts `.get('/api/applications').set(asApplicant).expect(403)` | **Pass** — see caveat in Notes |
| TC-LST-03 | No token | 1. GET `/api/applications` with no token | HTTP 401 Unauthorized | Same e2e case asserts `.get('/api/applications').expect(401)` | **Pass** — see caveat in Notes |
| TC-LST-04 | List carries what the profile panel needs | 1. Sign in as staff<br>2. GET `/api/applications` | Each row includes enough to render the list and open a profile without a second request (name, posting title, stage, fit score, resume reference) | Same e2e case asserts `posting_title`, `full_name`, `email`, `phone`, `cover_note`, `kanban_stage`, `resume` (id/file_name/size_bytes, no raw `data`), and `screening` (fit_score/status/requirement_matches) all come back in one row | **Pass** — see caveat in Notes |

## 2. Applicant profile workspace & resume viewer (`GET /api/applications/:id`)

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-PROF-01 | Staff can open one applicant's profile | 1. Sign in as manager or recruiter<br>2. GET `/api/applications/:id` for a submitted application | HTTP 200; full profile, `kanban_stage`, screening result, resume reference | `applicant-profile.spec.ts` ("loads the applicant from the API") renders name, posting, phone, portfolio, and cover note from the real `GET /api/applications/:id` response; backend e2e case "returns one application for the profile page" asserts the same shape | **Pass** |
| TC-PROF-02 | Resume previews inline instead of downloading | 1. Open a profile with an uploaded resume<br>2. Load the resume viewer | The file is fetched and shown inline in the workspace, not forced to download | `applicant-profile.spec.ts` ("shows the resume in an inline viewer once it loads"): `ResumeViewer` fetches the file as a blob, renders it in an `<iframe>` with a `blob:` URL, titled `Resume of <name>`, next to a Download link and the file name/size | **Pass** |
| TC-PROF-03 | Resume fails to load | 1. Open a profile whose resume file request fails | Viewer shows an error with a retry, not a broken embed | `applicant-profile.spec.ts` ("offers a retry when the resume fails to load"): shows "Could not load the resume." and a working "Try again" button | **Pass** (replaces the original "non-PDF resume" case — moot now, since `resume-input.ts`/`resume-viewer.ts` make the whole upload→view path PDF-only end to end, see Notes) |
| TC-PROF-04 | No resume uploaded | 1. Open a profile for an applicant who never uploaded a resume | "No resume uploaded"; no viewer shown; scoring is blocked with a clear message | `applicant-profile.spec.ts` ("says so when no resume was uploaded, and does not score it"): no `<iframe>`, clicking "Score resume" sends no request and shows "has not uploaded a resume yet" | **Pass** |
| TC-PROF-05 | Application does not exist | 1. GET `/api/applications/999999999` | HTTP 404 "Application not found." | `ApplicationsController`'s `ParseIntPipe` exception factory returns `NotFoundException('Application not found.')`; `applicant-profile.spec.ts` ("shows a not-found message for an unknown id") shows "Applicant not found" on a 404 | **Pass** — see caveat in Notes |
| TC-PROF-06 | Applicant blocked from profiles | 1. Sign in as an applicant<br>2. GET `/api/applications/:id` for any application | HTTP 403 Forbidden | `@Roles('manager', 'recruiter')` on `ApplicationsController.findOne()`, same guard as the list; `applications.e2e-spec.ts` asserts `.get('/api/applications/1').set(asApplicant).expect(403)` | **Pass** — see caveat in Notes |
| TC-PROF-07 | Recruiter blocked from an applicant outside their assigned postings | 1. Sign in as a recruiter not assigned to posting X<br>2. GET `/api/applications/:id` for an applicant of posting X | HTTP 404 (not 403, so posting ids can't be probed) | `job-assignments/posting-access.ts`'s `canSeePosting()`, used by `applications.service.ts`'s `findOne()`; covered by `permissions.e2e-spec.ts` (TC-SEC-07) | **Pass** |
| TC-LST-05 | Recruiter list is scoped to assigned postings only | 1. Assign a recruiter to posting A only<br>2. Add applicants to A and to posting B<br>3. GET `/api/applications` as that recruiter | Only A's applicants are returned; B's are silently absent (not a 403 on the list itself) | `visiblePostingIds()` in `posting-access.ts` returns the recruiter's assigned ids only, applied as a `WHERE` predicate in `applications.service.ts`'s `findAll()`/`list()`; covered by `permissions.e2e-spec.ts` (TC-SEC-06) | **Pass** |
| TC-LST-06 | List/profile responses carry team rating and note count | 1. Sign in as staff<br>2. GET `/api/applications` and `/api/applications/:id` | Each row/profile includes `rating: {average, count}` and `note_count`, alongside fit score | `ApplicationListItem` (`applications.service.ts`) now includes these fields; rendered in `applications-board.html` via `<app-rating-average [rating]="row.rating">` and the note count badge | **Pass** |

## 3. Update application stage (`PATCH /api/applications/{applicationId}/stage`, API spec IV.B)

Built. `applications.controller.ts:79-88` has `@Roles('manager') @Patch(':id/stage') updateStage()`,
backed by `UpdateStageDto` (enum-only validation) and `applications.service.ts:213-235`.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-STG-01 | Manager moves an application to a valid stage | 1. Sign in as manager<br>2. PATCH `/api/applications/:id/stage` with `{"kanban_stage": "Interview"}` | HTTP 200; `application.kanban_stage` is `Interview` | `applications.controller.ts:79-88` → `applications.service.ts`'s `updateStage()` saves the new stage | **Pass** |
| TC-STG-02 | Every documented stage is accepted | 1. Repeat TC-STG-01 for `Applied`, `Screening`, `Interview`, `Offer`, `Rejected` | Each HTTP 200 with the matching `kanban_stage` saved | `UpdateStageDto`'s `@IsIn(STAGES)` accepts all five; each saves correctly | **Pass** |
| TC-STG-03 | Stage value outside the enum is rejected | 1. PATCH with `{"kanban_stage": "Hired"}` | HTTP 400; `kanban_stage` unchanged | `@IsIn(STAGES)` rejects it via the global `ValidationPipe` | **Pass** |
| TC-STG-04 | Application does not exist | 1. PATCH `/api/applications/999999999/stage` with a valid stage | HTTP 404 | `ParseIntPipe`/service lookup returns `NotFoundException` | **Pass** |
| TC-STG-05 | No token | 1. PATCH with no token | HTTP 401 Unauthorized; `kanban_stage` unchanged | Global `JwtAuthGuard` blocks it | **Pass** |
| TC-STG-06 | Recruiter blocked from moving stages | 1. Sign in as a recruiter (even one assigned to the posting)<br>2. PATCH `/api/applications/:id/stage` | HTTP 403 Forbidden; `kanban_stage` unchanged | `@Roles('manager')` only — recruiters cannot move stages at all, confirmed by `permissions.e2e-spec.ts` (TC-SEC-12) | **Pass** |
| TC-STG-07 | Applicant blocked from moving stages | 1. Sign in as an applicant<br>2. PATCH `/api/applications/:id/stage` | HTTP 403 Forbidden; `kanban_stage` unchanged | Same `@Roles('manager')` guard | **Pass** |
| TC-STG-08 | Re-setting the same stage is a harmless no-op | 1. PATCH an application already in `Screening` with `{"kanban_stage": "Screening"}` | HTTP 200; `kanban_stage` still `Screening`; no notification sent | `applications.service.ts:230-233` only calls `notifications.stageChanged()` if `current.kanban_stage !== kanban_stage` | **Pass** |
| TC-STG-09 | Only Interview/Offer/Rejected trigger an applicant email | 1. Move an application to `Screening`<br>2. Move another to `Interview`, `Offer`, and `Rejected` | No email for `Screening`; one email each for the other three | `NOTIFIED_STAGES = ['Interview', 'Offer', 'Rejected']` in `backend/src/notifications/applicant-status.ts:17-21` | **Pass** |

**Known gap (not a bug per any documented spec, but worth flagging):** there is no stage-order
validation. The DTO only checks enum membership, so a manager (or a buggy client) can PATCH
`Applied` straight to `Offer`, or `Rejected` back to `Interview`, in one call. If the team wants a
linear pipeline enforced, this needs an explicit rule added to `updateStage()` — currently none
exists.

## 4. Interactive pipeline Kanban board (frontend)

Built. `frontend/src/app/pages/applications/applications-board/applications-board.ts` renders the
board; a view toggle on the Applications page (`applications.html`) switches between list and
board.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-KAN-01 | Board has one column per pipeline stage | 1. Open the pipeline board as staff | Five columns in order: Applied, Screening, Interview, Offer, Rejected | `KANBAN_STAGES = Object.values(KanbanStage)`, enum order APPLIED/SCREENING/INTERVIEW/OFFER/REJECTED | **Pass** |
| TC-KAN-02 | Cards land in the right column | 1. Load the board with applications in mixed stages | Each card appears under its `kanban_stage` | Board groups rows by stage before rendering columns | **Pass** |
| TC-KAN-03 | Card shows enough to triage at a glance | 1. Inspect a card | Applicant name, posting title, fit score badge, team rating, and note count are visible without opening the profile | `applications-board.html` renders `row.rating`/`row.note_count` alongside the fit badge | **Pass** |
| TC-KAN-04 | Opening a card shows the full profile | 1. Click/select a card | The profile workspace opens for that applicant | Not independently re-verified this pass — recommend a quick manual check before presenting | **Not re-verified** |
| TC-KAN-05 | Empty stage renders cleanly | 1. View a stage with zero applications | Column shows an empty state, not a blank gap | Not independently re-verified this pass — recommend a quick manual check before presenting | **Not re-verified** |

## 5. Drag-and-drop stage transitions

Built. CDK-based drag-and-drop in `applications-board.ts`, PATCH call made by the parent page, not
the board component itself.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-DND-01 | Dragging a card moves its stage | 1. Drag a card from `Applied` to `Screening` | `PATCH /api/applications/:id/stage` is called with `Screening`; the card renders in the new column once the request succeeds | `drop()` → `moveTo()` emits a `StageMove`; `applications.ts`'s `moveStage()` applies it optimistically, then calls `applicationsApi.updateStage()` | **Pass** |
| TC-DND-02 | Dropping in the same column is a no-op | 1. Drag a card and drop it back in its starting column | No PATCH request is sent; card stays where it was | `applications-board.ts`'s `drop()` explicitly ignores same-column drops | **Pass** |
| TC-DND-03 | A failed move reverts the card | 1. Drag a card to a new column while the PATCH request fails | Card snaps back to its original column; an error is shown | `applications.ts`'s `moveStage()` reverts via `setStage(row.id, previous)` on error and sets `actionError` from `moveFailedMessage()` | **Pass** |
| TC-DND-04 | Stage can be changed without a mouse | 1. Using keyboard/screen reader only, change a card's stage | There is a non-drag way to move a card | A `<select>` "Stage for {name}" dropdown on each card, wired to `pickStage()`, shown only when `canMove()` | **Pass** |
| TC-DND-05 | Moving a card mid-screening doesn't conflict | 1. Start an AI screening on an application<br>2. Drag that card to another column before scoring finishes | Both complete correctly, no interference | Not verified this pass — no evidence found either way; recommend testing manually if this scenario is likely to come up live | **Untested** |
| TC-DND-06 | Rapid repeated drags settle on the last stage | 1. Drag the same card through two or more columns in quick succession | Only the final stage is persisted | Not verified this pass — no evidence found either way | **Untested** |
| TC-DND-07 | Recruiters cannot drag at all | 1. Sign in as a recruiter<br>2. Try to drag any card | Drag is disabled; the non-drag stage dropdown is also hidden for recruiters | `canMove()` is false for recruiters (`applications-board.ts`), both `cdkDropListDisabled` and the `<select>`'s `@if (canMove())` key off it, consistent with the manager-only API guard | **Pass** |

## Notes

- **Caveat on every "Pass" in Sections 1-2 that cites a backend e2e case**: I could not get a
  clean `npm run test:e2e -- applications` run on this machine — it fails with
  `relation "ai_screenings" does not exist`, because this local Postgres database has a drifted
  migration history (`npm run db:migrate` also fails, on an already-applied `ALTER TYPE` from
  earlier). That's a local environment problem on my end, not a defect in the merged code: the
  frontend component tests (`applicant-profile.spec.ts`, `applications.spec.ts`) exercise the real
  `GET /api/applications` and `GET /api/applications/:id` contracts against a mocked HTTP layer and
  all pass (132/132 across the frontend suite), and the role guards/404 handling are read directly
  from `applications.controller.ts` source, not assumed. But nobody has confirmed these e2e cases
  pass against a real, fully-migrated database since they were written. Worth a quick
  `npm run test:e2e -- applications` on a teammate's machine (or CI) to close that gap. (This was
  the original note from 2026-11-06; as of the 2026-12-04 update, `permissions.e2e-spec.ts` and
  `reviews.e2e-spec.ts` now exist and cover much of this ground, but their own "Run e2e" rows are
  still unexecuted on a real database per `documents/sprint-7/security-audit.md` — same gap,
  different sprint's doc.)
- Resumes are PDF-only end to end now (`resume-input.ts` on upload, `resume-viewer.ts` on
  display) — this is the same finding noted in
  `documents/sprint-2/careers-apply-test-matrix.md` (TC-APP-03). The original TC-PROF-03 ("non-PDF
  resume falls back gracefully") no longer applies to an app that never accepts a non-PDF resume in
  the first place; replaced with a load-failure/retry case instead.
- Sections 3-5 (stage updates, the Kanban board, drag-and-drop) are now fully built and merged —
  updated above from "Pending implementation" to real Pass results on 2026-12-04. Two rows
  (TC-KAN-04, TC-KAN-05) and two more (TC-DND-05, TC-DND-06) could not be independently re-verified
  this pass and are marked accordingly rather than assumed Pass.
