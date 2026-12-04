# Applicant Search/Filters, Recruiter Assignment & Ratings Test Matrix - Sprint 5

Covers the three Sprint 5 feature cards on the board: "Applicant search, filters, and
multi-sort" (Pat), "Assign recruiters to postings" (Nicko), and "Shared notes and 1-5 star
ratings" (pau).

**Rewritten 2026-12-04 against current code.** The original 2026-11-14 version of this matrix
found all three cards marked Done on the board while only search/filters (minus multi-sort) was
actually real. That gap is now closed — all three features are fully built and merged into `dev`:
multi-sort shipped (Section 2), recruiter assignment shipped as its own `job-assignments` module
(Section 3), and shared notes + 1-5 star ratings shipped as a `reviews` module (Section 4). The
original "not built" findings are preserved further down in the Notes section for the historical
record, since that was an accurate report of the board being wrong at the time.

One cross-cutting note: posting-scoped access for notes/ratings (a recruiter only seeing
notes/ratings for postings they're assigned to) was tightened later, in the Sprint 7 security
audit (`documents/sprint-7/security-audit.md`, finding #4) — it's covered here in Section 4
because it's the same feature, even though the fix landed in a later sprint.

## 1. Applicant search and filters (real, in `dev`)

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-SRC-01 | Search matches by name | 1. Open Applications as staff<br>2. Type part of an applicant's full name into the search box | List narrows to applicants whose name contains the text (case-insensitive) | `searched` computed filter does `r.full_name.toLowerCase().includes(q)` in `applications.ts`; `applications.spec.ts` covers search-by-name | **Pass** |
| TC-SRC-02 | Search matches by email | 1. Type part of an applicant's email into the search box | List narrows the same way, matching on email | Same computed filter also checks `r.email.toLowerCase().includes(q)` | **Pass** |
| TC-SRC-03 | Search has no matches | 1. Type text that matches no one | Empty state: "No applicants match these filters." with a "Clear filters" button | `applications.html` `@empty` block renders this exact message when `rows().length` is nonzero but `visible()` is empty; "Clear filters" resets `query`, `posting`, and `filter` to defaults | **Pass** |
| TC-SRC-04 | Posting filter narrows the list | 1. Pick one posting from the "Posting" dropdown | Only applicants for that posting remain | `posting()` is ANDed into the `searched` filter; dropdown options come from `postings()`, the distinct set of posting titles in the loaded rows | **Pass** |
| TC-SRC-05 | Fit-tier chips narrow the list and show live counts | 1. Click a fit-tier chip (Strong / Possible / Weak / Not scored) | Only applicants in that tier show; each chip's count reflects the current search+posting filter, not the unfiltered total | `filters()` computed recomputes counts from `searched()` (post search/posting, pre fit-filter), so chip counts update as you type or change posting; `filter()` is applied on top in `visible()` | **Pass** |
| TC-SRC-06 | Search, posting, and fit filter combine with AND | 1. Set a search term, a posting, and a fit-tier chip together | Only rows matching all three remain | `visible()` is built by chaining `searched()` (search + posting) then filtering by `fitGroup(r) === f`; no OR logic anywhere in the chain | **Pass** |

## 2. Multi-sort (built)

`frontend/src/app/pages/applications/applicant-search/applicant-search.ts` defines `SortOption`
(`FIT_HIGH`, `FIT_LOW`, `RATING_HIGH`, `RATING_LOW`, `NEWEST`, `OLDEST`, `NAME_AZ`, `NAME_ZA`) and
`sortApplications(rows, [primary, secondary])`. The toolbar (`search-toolbar.ts`) exposes two
dropdowns: "Sort by" (primary) and a "then by" secondary that excludes whatever the primary is
currently set to.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-SRT-01 | Sort by fit score | 1. Select "Fit score: high to low" (or low to high) | Rows order by fit score, unscored last either way | `applicant-search.spec.ts` ("sorts by fit score with unscored applicants last either way") | **Pass** |
| TC-SRT-02 | Sort by team rating | 1. Select "Rating: high to low" (or low to high) | Rows order by team rating, unrated last either way | `applicant-search.spec.ts` ("sorts by team rating with unrated applicants last either way") | **Pass** |
| TC-SRT-03 | Sort by date and by name | 1. Select Newest, Oldest, Name A-Z, Name Z-A in turn | Rows order accordingly for each | `applicant-search.spec.ts` ("sorts by date and by name") | **Pass** |
| TC-SRT-04 | A second sort key breaks ties | 1. Pick a primary sort with ties (e.g. same stage)<br>2. Pick a secondary "then by" key | Rows matching on the primary key are ordered by the secondary key | `applicant-search.spec.ts` ("breaks ties with the second sort"): `sortApplications(rows, [primary, secondary])` | **Pass** |
| TC-SRT-05 | "Then by" can't duplicate the primary sort | 1. Set a primary sort<br>2. Open the "then by" dropdown | The option matching the current primary sort is excluded from the list | `search-toolbar.ts`'s `thenByOptions` computed filters out `this.query().sort` | **Pass** |
| TC-SRT-06 | Picking "then by" the same as the primary clears it | 1. Set primary and secondary to the same option via some other path (e.g. switching primary to match the existing secondary) | Secondary resets to `null` rather than sorting by the same key twice | `search-toolbar.ts`: `isRepeat = query.thenBy === query.sort` clears `thenBy` | **Pass** |
| TC-SRT-07 | Sort survives filtering | 1. Apply a search/posting/fit filter, then change sort | The filtered subset re-sorts without losing the filter | `applications.ts`: `visible()`-style chain applies filter then `sortApplications()` | **Pass** |
| TC-SRT-08 | Clearing filters keeps the sort | 1. Set a sort and some filters<br>2. Click "Clear filters" | Filters reset to default; sort/thenBy stay as chosen | `applicant-search.spec.ts` ("counts the filters in use and clears them but not the sort") | **Pass** |

## 3. Assign recruiters to postings (built)

`backend/src/job-assignments/` — full module (controller, service, DTO, `posting-access.ts`).

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-ASN-01 | Manager assigns a recruiter to a posting | 1. Sign in as manager<br>2. `POST /api/job-assignments` with `{job_posting_id, user_id}` of a recruiter | HTTP 201 (or 200) with the assignment; posting now shows the recruiter | `job-assignments.controller.ts`'s `@Roles('manager')` create endpoint; service checks posting exists and the user is role `recruiter` (400 otherwise) | **Pass** |
| TC-ASN-02 | Multiple recruiters can be assigned to one posting, and one recruiter to multiple postings | 1. Assign a second recruiter to the same posting<br>2. Assign the same recruiter to a second posting | Both succeed | Unique constraint `job_assignments_posting_user_unique` is on the `(job_posting_id, user_id)` pair only — many-to-many | **Pass** |
| TC-ASN-03 | Duplicate assignment is rejected | 1. Assign the same recruiter to the same posting twice | HTTP 409 | Unique-violation caught and mapped to 409 "User is already assigned to this job posting." | **Pass** |
| TC-ASN-04 | Assigning a non-recruiter is rejected | 1. POST with a `user_id` belonging to a manager or applicant | HTTP 400 | Service requires `role === 'recruiter'`, 400 otherwise | **Pass** |
| TC-ASN-05 | Recruiter view filters to "my postings" | 1. Sign in as a recruiter with assigned postings<br>2. GET applications/job-postings with the "My postings" toggle on | List scoped to just that recruiter's assignments | `visiblePostingIds()`/`assignedPostingIds()` in `posting-access.ts` query `job_assignments` by `user_id` | **Pass** |
| TC-ASN-06 | Unassigning a recruiter | 1. `DELETE /api/job-assignments/:id` as manager | Assignment removed; posting no longer lists that recruiter; recruiter loses access to it | `job-assignments.controller.ts`'s `@Roles('manager')` delete endpoint; 404 if the assignment id doesn't exist | **Pass** |
| TC-ASN-07 | Non-manager blocked from assigning/unassigning | 1. Sign in as recruiter or applicant<br>2. Attempt `POST`/`DELETE /api/job-assignments` | HTTP 403 | Both routes are `@Roles('manager')` only; `GET` (list) is the only one open to recruiters too | **Pass** |

## 4. Shared notes and 1-5 star ratings (built)

`backend/src/reviews/` — full module (controller, service, DTOs, `rating-averages.ts`,
`review-counts.ts`), backed by `application_notes` and `application_ratings` in `schema.ts`.

| Case ID | Test Case Description | Steps | Expected Result | Actual Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TC-NTR-01 | Staff can add a note to an applicant | 1. Open an applicant's profile as staff with posting access<br>2. `POST /api/applications/:id/notes` with `{body}` | Note saves and is attached to that applicant | `reviews.controller.ts`'s create-note endpoint; `CreateNoteDto` requires 1-2000 chars, trimmed | **Pass** |
| TC-NTR-02 | Notes are shared across staff ("shared notes") | 1. Add a note as one recruiter<br>2. Sign in as a different recruiter/manager with access to the same posting | The other staff member sees the note | `listNotes()` has no author filter — all staff with posting access see all notes | **Pass** |
| TC-NTR-03 | Staff can rate an applicant 1-5 stars | 1. `PUT /api/applications/:id/rating` with `{rating: 1-5}` | Rating saves and displays on the profile/list | `SetRatingDto`'s `@IsInt @Min(1) @Max(5)`; upserts via `onConflictDoUpdate` on `(application_id, user_id)` | **Pass** |
| TC-NTR-04 | Rating is bounded to 1-5 | 1. `PUT` with `rating: 0` or `rating: 6` (API) | HTTP 400 | Rejected by the DTO validators; also backstopped by the DB check constraint `application_ratings_rating_range` | **Pass** |
| TC-NTR-05 | Multiple staff ratings on one applicant produce a team average | 1. Two different staff rate the same applicant differently<br>2. `GET /api/applications/:id/rating` | Both ratings recorded per-rater; response includes an `average` and `count` | `RatingSummary { average, count, my_rating, can_review }`; `ratingAverages()` computes `avg`/`count` server-side per application | **Pass** |
| TC-NTR-06 | Applicant cannot see or submit staff notes/ratings | 1. Sign in as applicant<br>2. Attempt any `/api/applications/:id/notes` or `/rating` route | HTTP 403; fields never exposed via `GET /api/applications/mine` either | Controller-level `@Roles('manager','recruiter')` on the whole reviews controller; `MyApplicationItem` carries no rating/note fields at all | **Pass** |
| TC-NTR-07 | Manager can delete any note; recruiter can only delete their own | 1. As manager, delete a note authored by someone else<br>2. As a recruiter, try the same on a note you didn't write<br>3. As that recruiter, delete your own note | 1: succeeds. 2: HTTP 403. 3: succeeds | `reviews.service.ts`: `if (user.role !== 'manager' && note.author_id !== user.id) throw ForbiddenException(...)` | **Pass** |
| TC-NTR-08 | A staff member can remove only their own rating | 1. `DELETE /api/applications/:id/rating` as the rater | Removes the caller's own rating only, not anyone else's | `reviews.service.ts`'s delete-rating handler scopes to the caller's `user_id` | **Pass** |
| TC-NTR-09 | Recruiter without posting access is blocked from notes/ratings | 1. Sign in as a recruiter not assigned to the posting<br>2. GET/POST notes or rating for that application | HTTP 404 (access hidden, not just forbidden) | `canSeePosting()`/`postingOf()` gate every reviews route; Sprint 7 security-audit finding #4 confirms this was tightened to match the rest of the applicant-data access rule | **Pass** |

## Notes

- **Historical record, from the original 2026-11-14 version of this matrix**: at that time, all
  three Sprint 5 board cards were marked Done while assignment and reviews had zero code anywhere
  (checked across every branch) and multi-sort was a single two-option dropdown. That finding was
  accurate for its time; it is superseded by the Sections above as of the current code.
- Section 1 (search/filters, not rewritten here) remains accurate and unchanged from the original
  matrix.
- The "Compare 2-4 applicants" feature (`applicant-compare/`, WBS 4.5.3.1) is a related but
  separate Sprint 6 feature, not part of this matrix's original three cards — see the Sprint 6
  test matrix for its coverage.
