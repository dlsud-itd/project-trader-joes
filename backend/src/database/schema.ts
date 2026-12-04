import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  uniqueIndex,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * TalentFlow database schema (Drizzle ORM).
 * Based on "TalentFlow Database Schema V2" in /documents.
 *
 * Sprint 1 only adds `users`. Add the other tables (job_postings,
 * applications, resumes, ...) in the sprint that builds each feature,
 * then run `npm run db:generate` to create a migration for them.
 *
 * Column names are snake_case so API responses match the API specification.
 */

export const userRoleEnum = pgEnum('user_role', [
  'manager',
  'recruiter',
  'applicant',
]);

/**
 * Roles created through POST /api/auth/register (manager-only). Applicants
 * self-register instead.
 */
export const STAFF_ROLES = ['manager', 'recruiter'] as const;

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  password_hash: varchar('password_hash', { length: 255 }).notNull(),
  first_name: varchar('first_name', { length: 100 }).notNull(),
  last_name: varchar('last_name', { length: 100 }).notNull(),
  role: userRoleEnum('role').notNull().default('recruiter'),
  /**
   * False when a manager turned the account off (migration 0011). It can't
   * sign in, but its notes and ratings stay.
   */
  is_active: boolean('is_active').notNull().default(true),
  /**
   * When the person clicked the link in their confirmation email (migration
   * 0017). Applicants can't apply until it is set; accounts that existed
   * before 0017, and staff accounts made by a manager, count as confirmed.
   */
  email_verified_at: timestamp('email_verified_at', { withTimezone: true }),
  /**
   * Goes up by one on every password change or reset (migration 0017).
   * Sign-in tokens carry the number they were made with, so older ones stop
   * working: changing a password signs out every other device.
   */
  token_version: integer('token_version').notNull().default(0),
  created_at: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updated_at: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type User = typeof users.$inferSelect;
export type UserRole = (typeof userRoleEnum.enumValues)[number];

/* ---------------------------------------------------------------- Sprint 2 */

/**
 * `open` accepts applications and shows on the careers page;
 * `closed` stops intake.
 */
export const jobPostingStatusEnum = pgEnum('job_posting_status', [
  'open',
  'closed',
]);

/** How the job is held (migration 0013). Optional on a posting. */
export const employmentTypeEnum = pgEnum('employment_type', [
  'Full-time',
  'Part-time',
  'Contract',
  'Internship',
]);

/** Where the work happens (migration 0013). Optional on a posting. */
export const workSetupEnum = pgEnum('work_setup', [
  'On-site',
  'Hybrid',
  'Remote',
]);

export const jobPostings = pgTable(
  'job_postings',
  {
    id: serial('id').primaryKey(),
    title: varchar('title', { length: 150 }).notNull(),
    department: varchar('department', { length: 100 }).notNull(),
    location: varchar('location', { length: 150 }).notNull(),
    description: text('description').notNull(),
    /**
     * One requirement per line. This is what the AI screening (Sprint 3)
     * scores resumes against, so each line should be a single criterion.
     */
    requirements: text('requirements').notNull(),
    /**
     * Monthly pay in Philippine pesos, shown on the careers page and when
     * applicants compare offers. Either end may be left out.
     */
    salary_min: integer('salary_min'),
    salary_max: integer('salary_max'),
    employment_type: employmentTypeEnum('employment_type'),
    work_setup: workSetupEnum('work_setup'),
    status: jobPostingStatusEnum('status').notNull().default('open'),
    created_by: integer('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    created_at: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('job_postings_status_idx').on(t.status),
    check(
      'job_postings_salary_check',
      sql`${t.salary_min} IS NULL OR ${t.salary_max} IS NULL OR ${t.salary_max} >= ${t.salary_min}`,
    ),
  ],
);

export const jobPostingsRelations = relations(jobPostings, ({ one }) => ({
  author: one(users, {
    fields: [jobPostings.created_by],
    references: [users.id],
  }),
}));

export type JobPosting = typeof jobPostings.$inferSelect;
export type JobPostingStatus = (typeof jobPostingStatusEnum.enumValues)[number];
export type EmploymentType = (typeof employmentTypeEnum.enumValues)[number];
export type WorkSetup = (typeof workSetupEnum.enumValues)[number];

/** Pipeline stages from the API specification (IV.B), in board order. */
export const kanbanStageEnum = pgEnum('kanban_stage', [
  'Applied',
  'Screening',
  'Interview',
  'Offer',
  // The applicant accepted the offer (added in migration 0018).
  'Hired',
  // The applicant turned the offer down (added in migration 0010).
  'Declined',
  'Rejected',
]);

/**
 * The applicant's answer to an offer (migration 0012). Accepting moves the
 * application to Hired; declining moves it to Declined.
 */
export const offerResponseEnum = pgEnum('offer_response', [
  'accepted',
  'declined',
]);

/** One candidate applying to one job posting. */
export const applications = pgTable(
  'applications',
  {
    id: serial('id').primaryKey(),
    job_posting_id: integer('job_posting_id')
      .notNull()
      .references(() => jobPostings.id, { onDelete: 'restrict' }),
    kanban_stage: kanbanStageEnum('kanban_stage').notNull().default('Applied'),
    /** Null until the applicant answers an offer; cleared on any move. */
    offer_response: offerResponseEnum('offer_response'),
    offer_responded_at: timestamp('offer_responded_at', { withTimezone: true }),
    submitted_at: timestamp('submitted_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('applications_job_posting_idx').on(t.job_posting_id)],
);

/** What the candidate typed into the careers page form. One per application. */
export const applicantProfiles = pgTable(
  'applicant_profiles',
  {
    id: serial('id').primaryKey(),
    application_id: integer('application_id')
      .notNull()
      .unique()
      .references(() => applications.id, { onDelete: 'cascade' }),
    full_name: varchar('full_name', { length: 150 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 30 }),
    portfolio_url: varchar('portfolio_url', { length: 255 }),
    cover_note: text('cover_note'),
    created_at: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index('applicant_profiles_email_idx').on(t.email)],
);

/** Postgres `bytea`: raw file bytes, read and written as a Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/**
 * The uploaded resume file. The PDF lives in the Appwrite resumes bucket
 * (`storage_file_id`), or in `data` for uploads from before Sprint 6 and
 * setups without Appwrite; Render's disk is wiped on every deploy, so never
 * on disk. `extracted_text` is read from the file on upload, or before
 * screening if that failed; `parsed_data_json` is unused.
 */
export const resumes = pgTable(
  'resumes',
  {
    id: serial('id').primaryKey(),
    application_id: integer('application_id')
      .notNull()
      .unique()
      .references(() => applications.id, { onDelete: 'cascade' }),
    /** Where staff download the file: /api/resumes/:id/file */
    file_url: varchar('file_url', { length: 255 }).notNull(),
    file_name: varchar('file_name', { length: 255 }).notNull(),
    mime_type: varchar('mime_type', { length: 100 }).notNull(),
    size_bytes: integer('size_bytes').notNull(),
    /** The file in the Appwrite resumes bucket. */
    storage_file_id: varchar('storage_file_id', { length: 64 }),
    /** The file itself, when it isn't in Appwrite. */
    data: bytea('data'),
    extracted_text: text('extracted_text'),
    parsed_data_json: jsonb('parsed_data_json'),
    uploaded_at: timestamp('uploaded_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Every resume has its file somewhere.
    check(
      'resumes_file_check',
      sql`${t.storage_file_id} IS NOT NULL OR ${t.data} IS NOT NULL`,
    ),
  ],
);

export const applicationsRelations = relations(applications, ({ one }) => ({
  posting: one(jobPostings, {
    fields: [applications.job_posting_id],
    references: [jobPostings.id],
  }),
  profile: one(applicantProfiles),
  resume: one(resumes),
  screening: one(aiScreenings),
}));

export const applicantProfilesRelations = relations(
  applicantProfiles,
  ({ one }) => ({
    application: one(applications, {
      fields: [applicantProfiles.application_id],
      references: [applications.id],
    }),
  }),
);

export const resumesRelations = relations(resumes, ({ one }) => ({
  application: one(applications, {
    fields: [resumes.application_id],
    references: [applications.id],
  }),
}));

export type Application = typeof applications.$inferSelect;
export type KanbanStage = (typeof kanbanStageEnum.enumValues)[number];
export type OfferResponse = (typeof offerResponseEnum.enumValues)[number];

/** Stages that are out of the pipeline: the applicant or the team said no. */
export const CLOSED_STAGES: readonly KanbanStage[] = ['Declined', 'Rejected'];

/** Stages where the process is over, either way: hired or out. */
export const FINISHED_STAGES: readonly KanbanStage[] = [
  'Hired',
  ...CLOSED_STAGES,
];
export type ApplicantProfile = typeof applicantProfiles.$inferSelect;
export type Resume = typeof resumes.$inferSelect;

/* ---------------------------------------------------------------- Sprint 3 */

/**
 * `completed` has a fit score; `failed` means the resume had no readable
 * text, or Gemini could not be reached or returned something unusable.
 * `failure_reason` says which, and the screening can be retried.
 */
export const screeningStatusEnum = pgEnum('screening_status', [
  'completed',
  'failed',
]);

/** How well the resume shows one posting requirement. */
export type RequirementMatch = {
  requirement: string;
  match: 'met' | 'partial' | 'missing';
  evidence: string;
};

/**
 * The AI fit score for one application (API spec VI). Retrying updates the
 * same row and adds one to `retry_count`.
 */
export const aiScreenings = pgTable('ai_screenings', {
  id: serial('id').primaryKey(),
  application_id: integer('application_id')
    .notNull()
    .unique()
    .references(() => applications.id, { onDelete: 'cascade' }),
  /** 0–100; null while the screening has failed. */
  fit_score: integer('fit_score'),
  explanation: text('explanation'),
  /** One entry per posting requirement, for the fit score breakdown card. */
  requirement_matches: jsonb('requirement_matches').$type<RequirementMatch[]>(),
  status: screeningStatusEnum('status').notNull(),
  /** Why the last screening failed, for the recruiter; null once it passes. */
  failure_reason: text('failure_reason'),
  /**
   * Why staff should double-check a completed score (a very short resume,
   * or matches the AI couldn't back up); null when it looks solid.
   */
  low_confidence_reason: text('low_confidence_reason'),
  retry_count: integer('retry_count').notNull().default(0),
  screened_at: timestamp('screened_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const aiScreeningsRelations = relations(aiScreenings, ({ one }) => ({
  application: one(applications, {
    fields: [aiScreenings.application_id],
    references: [applications.id],
  }),
}));

export type AiScreening = typeof aiScreenings.$inferSelect;
export type ScreeningStatus = (typeof screeningStatusEnum.enumValues)[number];

/* ---------------------------------------------------------------- Sprint 5 */

/**
 * A recruiter assigned to a job posting (API spec III). Each recruiter is
 * assigned to a posting at most once. Removed with the posting or the user.
 */
export const jobAssignments = pgTable(
  'job_assignments',
  {
    id: serial('id').primaryKey(),
    job_posting_id: integer('job_posting_id')
      .notNull()
      .references(() => jobPostings.id, { onDelete: 'cascade' }),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assigned_at: timestamp('assigned_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('job_assignments_posting_user_unique').on(
      t.job_posting_id,
      t.user_id,
    ),
    index('job_assignments_user_idx').on(t.user_id),
  ],
);

export const jobAssignmentsRelations = relations(jobAssignments, ({ one }) => ({
  posting: one(jobPostings, {
    fields: [jobAssignments.job_posting_id],
    references: [jobPostings.id],
  }),
  user: one(users, {
    fields: [jobAssignments.user_id],
    references: [users.id],
  }),
}));

export type JobAssignment = typeof jobAssignments.$inferSelect;

/** Longest note staff can leave on an applicant, in characters. */
export const NOTE_MAX_LENGTH = 2000;
/** Star ratings go from 1 to 5. */
export const RATING_MIN = 1;
export const RATING_MAX = 5;

/** The allowed ranges, written into the CHECK constraints below. */
const NOTE_LENGTH_RANGE = sql.raw(`between 1 and ${NOTE_MAX_LENGTH}`);
const RATING_RANGE = sql.raw(`between ${RATING_MIN} and ${RATING_MAX}`);

/** A note a manager or assigned recruiter left on an application. */
export const applicationNotes = pgTable(
  'application_notes',
  {
    id: serial('id').primaryKey(),
    application_id: integer('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    author_id: integer('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    created_at: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('application_notes_application_idx').on(t.application_id),
    check(
      'application_notes_body_length',
      sql`char_length(${t.body}) ${NOTE_LENGTH_RANGE}`,
    ),
  ],
);

/**
 * One 1–5 star rating per user per application. Rating again changes the
 * same row.
 */
export const applicationRatings = pgTable(
  'application_ratings',
  {
    id: serial('id').primaryKey(),
    application_id: integer('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    created_at: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique('application_ratings_application_user_unique').on(
      t.application_id,
      t.user_id,
    ),
    check('application_ratings_rating_range', sql`${t.rating} ${RATING_RANGE}`),
  ],
);

export type ApplicationNote = typeof applicationNotes.$inferSelect;
export type ApplicationRating = typeof applicationRatings.$inferSelect;

/* ---------------------------------------------------------------- Sprint 8 */

/** How the applicant joins the interview (migration 0014). */
export const interviewModeEnum = pgEnum('interview_mode', [
  'in_person',
  'online',
]);

/**
 * A scheduled interview for one application. An application can have more
 * than one (e.g. a second round); rescheduling updates the same row, and
 * cancelling sets `cancelled_at` so the history stays.
 */
export const interviews = pgTable(
  'interviews',
  {
    id: serial('id').primaryKey(),
    application_id: integer('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    scheduled_at: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    duration_minutes: integer('duration_minutes').notNull().default(60),
    mode: interviewModeEnum('mode').notNull(),
    /** The address, for in-person interviews. */
    location: varchar('location', { length: 255 }),
    /** The video call link, for online interviews. */
    meeting_url: varchar('meeting_url', { length: 500 }),
    /** Shown to the applicant, e.g. "Bring a valid ID". */
    notes: text('notes'),
    /** Goes up on every reschedule, so calendars replace the old event. */
    sequence: integer('sequence').notNull().default(0),
    cancelled_at: timestamp('cancelled_at', { withTimezone: true }),
    created_by: integer('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    created_at: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('interviews_application_idx').on(t.application_id),
    // Each kind of interview has the detail the applicant needs to get there.
    check(
      'interviews_place_check',
      sql`(${t.mode} = 'in_person' AND ${t.location} IS NOT NULL) OR (${t.mode} = 'online' AND ${t.meeting_url} IS NOT NULL)`,
    ),
    check(
      'interviews_duration_check',
      sql`${t.duration_minutes} BETWEEN 15 AND 480`,
    ),
  ],
);

export const interviewsRelations = relations(interviews, ({ one }) => ({
  application: one(applications, {
    fields: [interviews.application_id],
    references: [applications.id],
  }),
}));

export type Interview = typeof interviews.$inferSelect;
export type InterviewMode = (typeof interviewModeEnum.enumValues)[number];

/** Where a recruiter's offer recommendation stands (migration 0015). */
export const offerRecommendationStatusEnum = pgEnum(
  'offer_recommendation_status',
  ['pending', 'approved', 'not_approved', 'withdrawn'],
);

/**
 * A recruiter asking a manager to make an applicant an offer. The applicant
 * isn't told; a manager approves (moves them to Offer, emailing them) or
 * doesn't. At most one is pending per application; decided ones stay for
 * history.
 */
export const offerRecommendations = pgTable(
  'offer_recommendations',
  {
    id: serial('id').primaryKey(),
    application_id: integer('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    recommended_by: integer('recommended_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** Why the recruiter recommends them; shown to managers. */
    note: text('note').notNull(),
    status: offerRecommendationStatusEnum('status')
      .notNull()
      .default('pending'),
    decided_by: integer('decided_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    decided_at: timestamp('decided_at', { withTimezone: true }),
    /** The manager's reason when they don't approve. */
    decision_note: text('decision_note'),
    created_at: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('offer_recommendations_application_idx').on(t.application_id),
    // Only one open recommendation per applicant.
    uniqueIndex('offer_recommendations_one_pending_idx')
      .on(t.application_id)
      .where(sql`${t.status} = 'pending'`),
  ],
);

export type OfferRecommendation = typeof offerRecommendations.$inferSelect;
export type OfferRecommendationStatus =
  (typeof offerRecommendationStatusEnum.enumValues)[number];

/** What happened to an application, for its activity log (migration 0016). */
export const applicationEventTypeEnum = pgEnum('application_event_type', [
  'applied',
  'stage_changed',
  'interview_scheduled',
  'interview_rescheduled',
  'interview_cancelled',
  'offer_recommended',
  'recommendation_withdrawn',
  'recommendation_approved',
  'recommendation_not_approved',
  'offer_accepted',
  'offer_declined',
  'applicant_message',
]);

/**
 * The activity log: one row per thing that happened to an application, so
 * staff can see who did what and when. Rows are only ever added.
 */
export const applicationEvents = pgTable(
  'application_events',
  {
    id: serial('id').primaryKey(),
    application_id: integer('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    type: applicationEventTypeEnum('type').notNull(),
    /** The staff member who did it; null for the applicant or the system. */
    actor_id: integer('actor_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** Who did it, kept even if their account is later deleted. */
    actor_name: varchar('actor_name', { length: 210 }),
    from_stage: kanbanStageEnum('from_stage'),
    to_stage: kanbanStageEnum('to_stage'),
    /** A short human detail, e.g. the interview time or "applicant emailed". */
    detail: text('detail'),
    created_at: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index('application_events_application_idx').on(t.application_id)],
);

export type ApplicationEvent = typeof applicationEvents.$inferSelect;
export type ApplicationEventType =
  (typeof applicationEventTypeEnum.enumValues)[number];
