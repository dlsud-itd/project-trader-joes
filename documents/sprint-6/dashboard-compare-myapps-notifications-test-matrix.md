# Dashboard, Compare & Notifications Test Matrix - Sprint 6

Written 2026-12-04, covering the features that shipped in Sprint 6 (commits 2026-11-14 to
2026-11-21) but had no test matrix of their own until now: the recruiter/manager dashboard
metrics, the "Compare 2-4 applicants" feature, email notifications, and moving resume storage to
Appwrite.

Note: "My Applications" (`GET /api/applications/mine`) also shipped in this commit range, but it
already has full, accurate coverage in `documents/sprint-5/my-applications-test-matrix.md` — not
duplicated here to avoid two matrices drifting apart on the same endpoint.

## 1. Dashboard metrics and links

`frontend/src/app/pages/dashboard/dashboard.ts` computes the cards; `dashboard.html` renders them
plus a stage chart and a per-posting breakdown chart.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-DSH-01 | Open/closed postings card | 1. Open the dashboard as manager or recruiter | Card shows counts of open and closed postings | `dashboard.ts:117-121` computes `postings` from loaded posting rows | **Pass** |
| TC-DSH-02 | Total candidates card | 1. Open the dashboard | Card shows total candidate count | `dashboard.ts:124-129` computes `candidates` | **Pass** |
| TC-DSH-03 | "New this week" card | 1. Open the dashboard with some applications submitted in the last 7 days | Card counts only those | `dashboard.ts:130-136` computes `new` | **Pass** |
| TC-DSH-04 | "Awaiting your rating" card | 1. Open the dashboard as a staff member with un-rated applicants in their scope | Card counts applicants this user hasn't rated yet | `dashboard.ts:137-143` computes `awaiting` | **Pass** |
| TC-DSH-05 | Stage chart and per-posting breakdown render | 1. Open the dashboard | Both charts render with data | `dashboard.html:134-152` renders `<app-stage-chart>` and `<app-posting-breakdown>` | **Pass** |
| TC-DSH-06 | Candidates/new/awaiting cards and stage-chart bars link through to Applications | 1. Click the "Total candidates", "New this week", or "Awaiting your rating" card, or a stage-chart bar | Opens Applications with the matching filter pre-applied | `dashboard.ts:124-143` and `:156` all use `this.link(...)` to route to `AppPath.APPLICATIONS` with query params | **Pass** |
| TC-DSH-07 | "Open postings" card link | 1. Click the "Open/closed postings" card | *Per the page's own doc comment (`dashboard.ts:53`), this should also open Applications with a filter* | It actually routes to `AppPath.POSTINGS` with empty query params (`dashboard.ts:117-121`) — opens the Job Postings page, not Applications | **Fail — contradicts the page's own doc comment** |

**Flag for the presentation**: TC-DSH-07 is a real inconsistency, not a demo risk you need to
avoid — the card still does something reasonable (it opens Job Postings), it just isn't the
"every number links to Applications" behavior the walkthrough script and the code's own comment
both claim. Either fix the link before presenting, or only demonstrate the click-through on the
candidates/new/awaiting cards or a stage-chart bar, not the postings card.

## 2. Compare 2-4 applicants

`frontend/src/app/pages/applications/applicant-compare/` — client-side only, no dedicated
endpoint; operates on rows already loaded by the Applications page.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-CMP-01 | Selecting 2-4 applicants enables Compare | 1. Tick 2 to 4 applicant checkboxes on the same posting<br>2. Click Compare | Side-by-side comparison view opens | `compare.ts`: `MIN_COMPARE = 2`, `MAX_COMPARE = 4`; selection round-trips through the `?compare=id,id` query param | **Pass** |
| TC-CMP-02 | Fewer than 2 or more than 4 selected | 1. Select 1, or select 5+ | Compare action is disabled or the extra selection is rejected | Bounded by `MIN_COMPARE`/`MAX_COMPARE` in `compare.ts` | **Pass** |
| TC-CMP-03 | Comparison is restricted to the same posting | 1. Select applicants from two different postings | Not offered as comparable (fit scores aren't comparable across postings) | `sharedPosting()` in `compare.ts` requires a single shared posting | **Pass** |
| TC-CMP-04 | Best fit score is highlighted | 1. Compare 2+ applicants with different fit scores | The highest score is visually called out | `bestFitIds()` in `compare.ts`; `ApplicantCompare` component highlights it | **Pass** |
| TC-CMP-05 | Removing an applicant while above the minimum | 1. In the compare view with 3+ selected, remove one | Removal succeeds, view updates | `canRemove()` in `applicant-compare.ts` allows removal while count stays `> MIN_COMPARE` (2) | **Pass** |
| TC-CMP-06 | Removing down to the minimum is blocked | 1. In the compare view with exactly 2 selected, try to remove one | Removal is blocked/disabled | Same `canRemove()` check | **Pass** |
| TC-CMP-07 | Back to list | 1. From the compare view, click "Back to list" | Returns to the Applications list, selection cleared or preserved per design | Not independently re-verified this pass | **Not re-verified** |

## 3. Email notifications

`backend/src/notifications/` — fire-and-forget email sends, don't block the API response.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-NOT-01 | Application-received email on submit | 1. Submit a new application | An email is sent to the applicant; the submit response isn't delayed by it | `applications.service.ts`: `void this.notifications.applicationReceived(application.id)` inside `submit()` — fire-and-forget | **Pass** |
| TC-NOT-02 | Stage-change email only for Interview/Offer/Rejected | 1. Move an application to `Screening` (no email expected)<br>2. Move applications to `Interview`, `Offer`, and `Rejected` in turn (email expected each time) | No email for `Screening`; one email each for the other three | `NOTIFIED_STAGES = ['Interview', 'Offer', 'Rejected']` in `applicant-status.ts:17-21`; `stageChanged()` checks `isNotifiedStage()` | **Pass** |
| TC-NOT-03 | Re-setting the same stage sends no duplicate email | 1. PATCH an application to the stage it's already in | No email sent | `applications.service.ts:230-233` only notifies `if (current.kanban_stage !== kanban_stage)` | **Pass** |
| TC-NOT-04 | Email failure doesn't break the request | 1. Simulate the email provider failing (e.g. bad API key) | The triggering API call (submit/stage update) still returns its normal success response | Email sends are `void`-called, not awaited by the response path | **Pass** |

Note: the email provider was Resend at the time this feature shipped in Sprint 6, then switched to
Brevo (with a fallback) in Sprint 7 (`documents/sprint-7/security-audit.md` doesn't cover this
directly — see that sprint's PR #68). The notification *behavior* above (which stages notify, fire-
and-forget) is unaffected by which provider sends the email.

## 4. Resume storage (moved to Appwrite)

`backend/src/resumes/resume-storage.ts` — resumes now live in an Appwrite Storage bucket instead
of the Postgres database, to keep the database small.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-STO-01 | New upload goes to Appwrite when configured | 1. With `APPWRITE_*` env vars set, upload a resume | File is stored in the Appwrite bucket; the resume row gets a `storage_file_id`, not raw `data` | `ResumeStorage.isEnabled()` is true when all four `APPWRITE_*` vars are set; `upload()` POSTs the file to the bucket | **Pass** |
| TC-STO-02 | Falls back to database storage without Appwrite configured | 1. Unset any one `APPWRITE_*` var<br>2. Upload a resume | Upload still succeeds; file bytes saved in the database `data` column instead | `isEnabled()` returns false if any of the four vars is missing — doc comment: "a local setup without Appwrite keeps working" | **Pass** |
| TC-STO-03 | Download works for a file in Appwrite | 1. Request a resume stored in Appwrite (`storage_file_id` set) | File bytes returned correctly | `read()` calls `download(storage_file_id)` when that column is set | **Pass** |
| TC-STO-04 | Download still works for an old file stored in the database | 1. Request a resume from before the Appwrite migration (`data` set, no `storage_file_id`) | File bytes returned correctly from the database | `read()` falls back to the `data` column when `storage_file_id` is null | **Pass** |
| TC-STO-05 | Appwrite unavailable | 1. Simulate Appwrite timing out or returning an error on upload/download | HTTP 503 "Resume storage is not available right now. Try again in a moment." | `call()` catches network errors/timeout and throws `unavailable()`; `expectOk()` does the same for non-OK responses | **Pass** |
| TC-STO-06 | A resume row with neither storage id nor data | 1. (Data-integrity edge case) A row has both `storage_file_id` and `data` null | 503, logged as an error | `read()` explicitly checks this and throws `unavailable()` with a logged error | **Pass** |
| TC-STO-07 | Existing resumes were migrated, not lost | 1. Check resumes uploaded before the Appwrite change are still downloadable | They work via the database fallback (TC-STO-04), or were migrated by the one-off script | `backend/src/database/move-resumes-to-storage.ts` exists as a migration script — not re-run or verified against production data this pass | **Not re-verified — confirm the migration actually ran on the live database before presenting** |

## Notes

- This matrix didn't exist before 2026-12-04; Sprint 6 previously had a progress-update PDF but no
  QA test matrix of its own.
- TC-DSH-07 is a genuine, currently-unfixed inconsistency — worth a 10-minute fix
  (`dashboard.ts:117-121`, point the "Open postings" card's link at Applications like the other
  three cards, or update the doc comment to acknowledge it's intentionally different) before
  relying on it in a live demo.
- TC-CMP-07 and TC-STO-07 are flagged "Not re-verified" rather than assumed Pass — worth a quick
  manual check if either comes up during the presentation.
