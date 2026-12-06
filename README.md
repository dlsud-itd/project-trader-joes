# TalentFlow

AI-powered applicant screening and pipeline system by **Trader Joe's** for COMP019.

**▶ Watch our TalentFlow Defense: https://youtu.be/pxZS2kPRhPg**

Recruiters post jobs, applicants apply through an online form, an AI service scores each resume against the posting, and the hiring team moves candidates through a shared pipeline (Applied → Screening → Interview → Offer / Rejected).

## Live links

| | URL |
|---|---|
| Defense video | https://youtu.be/pxZS2kPRhPg |
| Web app | https://talentflow.appwrite.network |
| API | https://talentflow-api-0j7m.onrender.com (status: [`/api/health`](https://talentflow-api-0j7m.onrender.com/api/health)) |
| API docs | https://talentflow-api-0j7m.onrender.com/api/docs (only while `API_DOCS=true` is set on Render) |

> The API runs on Render's free tier and sleeps after 15 minutes without traffic. The first request after that can take up to a minute.

## Sample accounts

| Role | Email | Password |
|---|---|---|
| Recruitment Manager | `manager@talentflow.dev` | `Manager123!` |
| Recruiter | `recruiter@talentflow.dev` | `Recruiter123!` |
| Applicant | `applicant@talentflow.dev` | `Applicant123!` |

New ones are only added to an empty database **on your own computer** (or a test database with `SEED_SAMPLE_ACCOUNTS=true`). The live site also has these accounts, for demos.

## Team

| Member | Role |
|---|---|
| Allyson Aiven A. Martin | Project Manager / Developer |
| Patrick James S. Lauron | Technical Lead / Developer |
| Paula Mitchel O. Ng | UI/UX Designer / Developer |
| Nicko Albert B. Dela Cruz | Tester / Developer |
| Alarie S. Somuelo | Tester / Developer |

## Tech stack

| Layer | Tools | Hosted on |
|---|---|---|
| Frontend | Angular 22 (standalone components, signals), SCSS | Appwrite Sites |
| Backend | NestJS 12 REST API, JWT auth, role guards | Render |
| Database | PostgreSQL with Drizzle ORM | Neon |
| Testing | Vitest (both apps), Supertest (API e2e) | GitHub Actions |

## Project structure

```
project-trader-joes/
├── backend/              NestJS API
│   ├── drizzle/          SQL migrations (generated, commit these)
│   └── src/
│       ├── auth/         login, register, current user
│       ├── common/       guards, decorators, error filter
│       ├── database/     schema, migrations runner, seed
│       ├── health/       /api/health
│       └── users/
├── frontend/             Angular app
│   └── src/app/
│       ├── core/         auth service, interceptor, guards, API helpers
│       ├── layout/       signed-in shell (top bar + navigation)
│       └── pages/        login, dashboard, team
├── documents/            proposal, WBS, timeline, sprint documents
├── .github/              CI workflow and PR template
└── render.yaml           backend deployment config
```

## Getting started

**Requirements:** Node.js 24 (or 22.22.3+), and PostgreSQL 16+ installed locally or a free [Neon](https://neon.tech) database.

```bash
# 1. Install everything
npm run setup

# 2. Configure the backend
cp backend/.env.example backend/.env
#    then set DATABASE_URL and JWT_SECRET in backend/.env

# 3. Create the tables and sample accounts
npm run db:migrate --prefix backend

# 4. Start the API (localhost:3000) and the web app (localhost:4200)
npm run dev
```

Open http://localhost:4200 and sign in with a sample account. API docs are at http://localhost:3000/api/docs (needs `API_DOCS=true` in `backend/.env`).

## Common scripts

| Where | Command | What it does |
|---|---|---|
| root | `npm run dev` | Starts the API and web app together |
| root | `npm test` | Runs both test suites |
| backend | `npm run db:generate` | Creates a migration after you change `src/database/schema.ts` |
| backend | `npm run db:migrate` | Applies migrations; seeds sample accounts on an empty local database |
| backend | `npm run db:seed` | Adds any missing sample account to a local database (refuses the live one) |
| backend | `npm run db:studio` | Opens a browser view of the database |
| backend | `npm run db:backup` | Saves a full copy of the database to `backend/backups/` |
| backend | `npm run db:restore -- <file> --yes` | Replaces the database with a backup |
| backend | `npm run test:e2e` | API tests against the database in `.env` |

## Database backups

The live database is on Neon. To keep a copy of it:

1. Put the live `DATABASE_URL` in `backend/.env` (it's in Render's environment variables).
2. Run `npm run db:backup --prefix backend`. It saves `backend/backups/talentflow-<date>.json` with every table. Resume PDFs kept in Appwrite Storage are not in this file; they stay in the Appwrite bucket.
3. Keep the file somewhere private, like a team Google Drive folder. **It contains applicants' personal data and password hashes**, so never commit it, post it, or send it in a group chat. `backups/` is in `.gitignore`.

To restore, preferably into a fresh database such as a new Neon branch:

1. Point `DATABASE_URL` at that database and run `npm run db:migrate --prefix backend`. The restore only runs if the database is on the same migration as the backup.
2. Run `npm run db:restore --prefix backend -- backups/talentflow-<date>.json`. It shows what it will replace and changes nothing yet.
3. Run the same command with `--yes` at the end. It deletes everything in that database and puts the backup back in one step, so it either fully works or changes nothing.

Make a backup before risky changes (like a big migration) and at the end of each sprint.

## Resume file storage

Resume PDFs go to an **Appwrite Storage** bucket when the four `APPWRITE_*` variables are set, so they don't use up Neon's free storage. The apply page and the API stay the same; only the server talks to Appwrite.

- **Locally you don't need Appwrite.** Leave the `APPWRITE_*` variables empty and resumes are saved in the database like before. Tests don't need it either.
- **To turn it on** (Render, or your own `.env`): in the Appwrite console create a bucket (allow PDF, max 5 MB), make an API key with `files.read` and `files.write`, then set `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `APPWRITE_RESUMES_BUCKET_ID`, and `APPWRITE_API_KEY`.
- **To move resumes uploaded before that** into the bucket: put the live `DATABASE_URL` and the `APPWRITE_*` values in `backend/.env`, make a backup first, then run `npm run resumes:move-to-storage --prefix backend` to see how many, and again with `-- --yes` to move them. It's safe to run more than once.
- If your `.env` points at a copy of the live database but has no Appwrite keys, resumes already in Appwrite can't be opened (you'll see "Resume storage is not available"). Everything else works.

## Applicant emails

Applicants get an email when they apply and when their application moves to Interview, Offer, or Rejected. Emails are sent in the background, so a slow or failed email never blocks or fails the request (failures are only logged).

- **Gmail (used in production):** set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, and `EMAIL_FROM` to that Gmail account, e.g. `TalentFlow <talentflow.team@gmail.com>`. Sends through the Gmail API over HTTPS, so it works on Render's free plan, which blocks the usual email ports. Reaches any address, about 500 emails a day.
- **Brevo:** used when the Gmail settings are empty. Set `BREVO_API_KEY` and `EMAIL_FROM` to a sender verified in Brevo. New free accounts may be held for review before they can send.
- **Resend (fallback):** used only when Gmail and Brevo aren't set. Without a verified domain it only delivers to the Resend account owner's email.
- **Neither key set:** email is turned off. This is the default locally and in tests.

To set up Gmail (one time, about 20 minutes):

1. In [Google Cloud Console](https://console.cloud.google.com), create a project and turn on the **Gmail API** (APIs & Services > Library).
2. Under **Google Auth Platform** (or **OAuth consent screen**), choose **External**, fill in the app name and your email, and add the Gmail account under **Test users**. Then click **Publish app** so it's **In production**; otherwise the refresh token stops working after 7 days. Google may show an "unverified app" warning; that's fine, since only the team signs in.
3. Under **Clients** (or **Credentials > Create credentials > OAuth client ID**), create a **Web application** client with `https://developers.google.com/oauthplayground` as an authorized redirect URI. Copy the client ID and secret.
4. Open the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground). In its settings (gear icon), tick **Use your own OAuth credentials** and paste the client ID and secret. In step 1, enter the scope `https://www.googleapis.com/auth/gmail.send`, click **Authorize APIs**, and sign in with the sending Gmail. In step 2, click **Exchange authorization code for tokens** and copy the **refresh token**.
5. In Render, set the three `GMAIL_*` values and `EMAIL_FROM`, then redeploy. To test it, move an applicant to Interview and check their inbox. If the log says `invalid_grant`, the refresh token was revoked or expired: repeat step 4.

To set up Brevo instead: create a free account at [brevo.com](https://www.brevo.com), add and verify the team Gmail under **Senders, Domains & Dedicated IPs > Senders**, then create a key under **SMTP & API > API Keys** with only **Transactional email** access. Under **Security > Authorised IPs**, turn off IP blocking, because Render has no fixed outgoing IP. In Render, set `BREVO_API_KEY` and `EMAIL_FROM`, then redeploy. You can keep `RESEND_API_KEY` as a backup: it's used only if `BREVO_API_KEY` is removed. To test it, move an applicant to Interview and check that applicant's inbox.

## API (Sprint 1)

All routes start with `/api`. Send the token from login as `Authorization: Bearer <token>`.

| Method | Route | Access | Spec |
|---|---|---|---|
| POST | `/auth/login` | Public | I.A |
| POST | `/auth/register` | Manager | I.B |
| POST | `/auth/register-applicant` | Public | – |
| GET | `/auth/me` | Signed in | – |
| GET | `/health` | Public | – |

Errors always look like `{ "error": "message", "details": ["..."] }`.

## Deployment setup (for reference)

1. **Database (Neon):** Singapore region. The connection string is stored only in Render's environment variables.
2. **API (Render):** web service from the `main` branch.
   - Root directory: `backend/`
   - Build command: `npm ci && npm run build`
   - Start command: `npm run start:prod` (runs migrations, then starts the API)
   - Health check path: `/api/health`
   - Environment: `NODE_VERSION=24`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN=1d` (applicants), `STAFF_JWT_EXPIRES_IN=8h` (staff), `API_DOCS` (leave unset to hide `/api/docs`), `CORS_ORIGINS`, `GEMINI_API_KEY`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `EMAIL_FROM` (see [Applicant emails](#applicant-emails)), and the `APPWRITE_*` keys
   - Auto-deploy is off; GitHub Actions triggers a deploy with the `RENDER_DEPLOY_HOOK` secret after each push to `main`.
3. **Web app (Appwrite Sites):** site connected to the `main` branch.
   - Root directory: `frontend`
   - Install command: `npm install`
   - Build command: `npm run build`
   - Output directory: `./dist/frontend/browser`
   - Fallback file: `index.html` (needed so refreshing `/dashboard` works)

## How we work (GitHub Flow)

```
feature branch ──PR──▶ dev ──PR at end of sprint──▶ main
```

- `dev` is where finished work is combined. `main` holds each sprint's release and is what goes live.
- Never push directly to `dev` or `main`. Both are protected: each PR needs 1 approval and passing CI.
- Start every branch from an up-to-date `dev`:
  ```bash
  git checkout dev
  git pull
  git checkout -b feat-job-postings-crud
  ```
- Branch names: `feat-…`, `fix-…`, `docs-…`, `chore-…`.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat(frontend): add careers page`.
- Open pull requests into `dev`. At the end of each sprint, the PM opens a `dev → main` release PR.
- Sprint documents go in `documents/sprint-N/`.

## 📐 Angular Coding Guidelines & Best Practices

This repository adheres to strict coding standards to maintain readability, security, and predictability across the codebase. Please review and follow these guidelines when writing code or submitting pull requests:

### 1. Project Setup & Static Assets
- **Git Ignore:** Always configure your `.gitignore` to exclude the `node_modules` directory.
- **Static Files:** Place static assets (images, videos, etc.) in `public/assets/` or directly inside the `public/` folder.

### 2. TypeScript Standards & Naming Conventions
- **Naming Cases:**
  - Use **PascalCase** for type aliases, classes, decorator functions, and enums.
  - Use **capitalized snake_case** for enum elements (e.g., `USER_ROLE`).
  - Variable and function names must be descriptive and reflect what they hold or do.
  - Boolean variables and functions should have yes/no answerable names (e.g., `isValid`, `hasProperty`, `isOnline()`).
- **Types & Variables:**
  - Never use the `any` or `Object` types.
  - Always specify types for every function parameter.
  - Use the `type` keyword (instead of `interface`) to structure objects.
  - Use `enum` to group related constants.
  - Leverage TypeScript's type inference: primitive variables initialized with a value do not require explicit types, but empty arrays or custom objects initialized with values must specify their types (e.g., `students: Student[] = []`).

### 3. Modern Angular Over Vanilla JS
- Avoid using Vanilla JS approaches (such as `querySelector`, `addEventListener`, or manual `async/await`) where native Angular and RxJS idioms apply.

### 4. Components, Templates, Forms, & Styling
- **Control Flow:** Use Angular's built-in control flow syntax (`@if`, `@for`) instead of legacy structural directives (`*ngIf`, `*ngFor`).
- **Imports:** Enclose all components in open and close brackets in your import statements.
- **Forms:** Always use **Reactive Forms** and form builders. Use the object form when creating form validators and explicitly specify return types for custom validator functions (`null` or `{ [errorKey]: string }`).
- **Styling:**
  - Never use `ngStyle`; keep all styles in CSS/SCSS files and use the `ngClass` directive instead.
  - When using the `::ng-deep` pseudo-class, always encapsulate it within a parent container like `:host`:
    ```scss
    :host {
      ::ng-deep p {
        background-color: red;
      }
    }
    ```
  - Keep CSS/SCSS nesting to a maximum of 3 levels.

### 5. Services & HTTP Architecture
- **Services for APIs:** Always create a dedicated service to implement HTTP requests. **Never** use `HttpClient` directly inside components.
- **Response Models:** Always create a model or interface/type to structure HTTP responses (avoid using `Object` or `any`).

### 6. RxJS & Observable Best Practices
- **No Nested Subscriptions:** Do not create an inner observable inside a subscription.
- **Use Operators:** Use `.pipe()` and appropriate RxJS operators to chain operations cleanly instead of nesting subscriptions manually.

### 7. Code Quality, Formatting, & Comments
- **Line Length:** Keep each line at a maximum of 80 columns.
- **Constants:** Avoid magic values by defining constant values or using centralized constants files.
- **Spacing:** Maintain proper spacing. Leave a maximum of 1 extra newline for readability.
- **Clean Code:** Regularly remove dead code, unused HTML elements, and unused files.
- **TODO Comments:** Use the strict TODO format for pending tasks:
  - HTML: `<!-- TODO(Lastname, Givenname): What needs to be done -->`
  - TS/JS: `// TODO(Lastname, Givenname): What needs to be done`

### 8. Version Control & Pull Requests
- Follow standard Git branching strategies and never push directly to `main`.
- Ensure all pull requests undergo code review and receive at least **1 approval** before merging.
### Deployments

| Part | Host | Deploys when |
|---|---|---|
| Web app | Appwrite Sites | A change is merged into `dev` |
| API | Render | A change is merged into `dev` and the CI **Backend** job passes |
| Database | Neon | Migrations run automatically on each API deploy |
