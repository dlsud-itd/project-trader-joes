import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, desc, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module.js';
import {
  type AiScreening,
  applicantProfiles,
  CLOSED_STAGES,
  type EmploymentType,
  type Interview,
  interviews,
  offerRecommendations,
  type WorkSetup,
  applications,
  jobPostings,
  type KanbanStage,
  type OfferResponse,
  resumes,
  users,
} from '../database/schema.js';
import type { AuthUser } from '../common/types/auth-user.js';
import {
  canSeePosting,
  visiblePostingIds,
} from '../job-assignments/posting-access.js';
import type { CreateApplicationDto } from './dto/create-application.dto.js';
import {
  latestRecommendations,
  type RecommendationView,
} from './offer-recommendation-view.js';
import {
  listEvents,
  noteEmail,
  recordEvent,
  withAppliedEntry,
} from '../activity/activity.js';
import { confirmedEmail } from './confirmed-email.js';
import { moveDetail, type RejectReason } from './reject-reasons.js';
import { isScoreOutdated, stageSinceMap } from './pipeline-timing.js';
import { applicantStatus } from '../notifications/applicant-status.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  NO_RATINGS,
  type RatingAverage,
  ratingAverages,
} from '../reviews/rating-averages.js';
import { noteCounts, userRatings } from '../reviews/review-counts.js';

/** One application in GET /api/applications and /api/applications/:id. */
export type ApplicationListItem = {
  id: number;
  job_posting_id: number;
  posting_title: string;
  full_name: string;
  email: string;
  phone: string | null;
  portfolio_url: string | null;
  cover_note: string | null;
  kanban_stage: KanbanStage;
  /** The applicant's answer to an offer; null until they answer. */
  offer_response: OfferResponse | null;
  offer_responded_at: Date | null;
  submitted_at: Date;
  /**
   * The uploaded file, without its bytes (download it from
   * /api/resumes/:id/file). Null until the upload finishes.
   */
  resume: {
    id: number;
    file_name: string;
    size_bytes: number;
    uploaded_at: Date;
  } | null;
  /** Null until the resume has been screened. */
  screening: AiScreening | null;
  /** The posting's requirements changed since it was scored; rescore it. */
  screening_outdated: boolean;
  /** When they moved into their current stage (or applied). */
  stage_since: Date;
  /** The team's average star rating; `average` is null until someone rates. */
  rating: RatingAverage;
  /** The signed-in user's own stars; null if they haven't rated. */
  my_rating: number | null;
  /** How many shared notes the team has left. */
  note_count: number;
  /** The next interview that isn't cancelled or over; null when none. */
  next_interview?: ApplicantInterview | null;
  /** The latest offer recommendation (pending or decided); null when none. */
  offer_recommendation?: RecommendationView | null;
};

/** What the review lookups found, keyed by application id. */
type ReviewMaps = {
  averages: Map<number, RatingAverage>;
  mine: Map<number, number>;
  notes: Map<number, number>;
  /** When each moved into its current stage, if it ever moved. */
  since: Map<number, Date>;
};

/**
 * One application in GET /api/applications/mine. Only what the applicant
 * may see: no AI screening, ratings, notes, or the internal stage name.
 */
export type MyApplicationItem = {
  id: number;
  job_posting_id: number;
  posting_title: string;
  posting_department: string;
  /** Where the role is, and what the posting says, for comparing offers. */
  posting_location: string;
  posting_description: string;
  /** One requirement per line. */
  posting_requirements: string;
  /** Monthly pay in pesos and the kind of job; null when not given. */
  posting_salary_min: number | null;
  posting_salary_max: number | null;
  posting_employment_type: EmploymentType | null;
  posting_work_setup: WorkSetup | null;
  submitted_at: Date;
  /** The stage as worded for the applicant, e.g. "Under review". */
  status: string;
  /** True while there's an offer waiting for the applicant's answer. */
  can_respond: boolean;
  /** The next interview that isn't cancelled or over; null when none. */
  next_interview: ApplicantInterview | null;
  /** When they accepted or declined the offer; null until then. */
  offer_responded_at: Date | null;
  /**
   * False when the resume upload after applying didn't finish; My
   * applications then lets them add it.
   */
  has_resume: boolean;
};

/** Messages an applicant can send the team about one application, per hour. */
export const CONTACT_LIMIT_PER_HOUR = 3;
const HOUR_MS = 60 * 60 * 1000;

export const CONTACT_MESSAGES = {
  notYet:
    'You can message the hiring team here once you have answered an offer. Until then, reply to their emails.',
  tooMany:
    "You've sent a few messages already. The team will reply by email; you can write again in an hour.",
  failed: 'Could not send your message right now. Try again in a few minutes.',
} as const;

/** An interview as the applicant sees it: no staff fields. */
export type ApplicantInterview = Pick<
  Interview,
  | 'id'
  | 'scheduled_at'
  | 'duration_minutes'
  | 'mode'
  | 'location'
  | 'meeting_url'
  | 'notes'
>;

/** An interview still shows to the applicant until it has ended. */
const ENDED_GRACE_MS = 60 * 60 * 1000;

/** Why an applicant can't answer an offer, by what the application is at. */
export const OFFER_CLOSED_MESSAGES = {
  accepted: 'You already accepted this offer.',
  declined: 'You already declined this offer.',
  notOffer: 'There is no open offer on this application.',
} as const;

/** Only one offer can be accepted at a time. */
export const alreadyAcceptedMessage = (title: string): string =>
  `You already accepted the offer for ${title}. To take this one instead, contact that hiring team first.`;

/** What the applicant's own views read: their application and the role. */
const MINE_COLUMNS = {
  id: applications.id,
  job_posting_id: applications.job_posting_id,
  posting_title: jobPostings.title,
  posting_department: jobPostings.department,
  posting_location: jobPostings.location,
  posting_description: jobPostings.description,
  posting_requirements: jobPostings.requirements,
  posting_salary_min: jobPostings.salary_min,
  posting_salary_max: jobPostings.salary_max,
  posting_employment_type: jobPostings.employment_type,
  posting_work_setup: jobPostings.work_setup,
  submitted_at: applications.submitted_at,
  kanban_stage: applications.kanban_stage,
  offer_response: applications.offer_response,
  offer_responded_at: applications.offer_responded_at,
  has_resume: sql<boolean>`exists (select 1 from ${resumes} where ${resumes.application_id} = ${applications.id})`,
};

/** Applications sent with this email, in any letter case. */
const sentWith = (email: string) =>
  eq(sql`lower(${applicantProfiles.email})`, email.toLowerCase());

/** What to read for each application, shared by the list and one-item views. */
const listQuery = {
  columns: {
    id: true,
    job_posting_id: true,
    kanban_stage: true,
    offer_response: true,
    offer_responded_at: true,
    submitted_at: true,
  },
  with: {
    posting: { columns: { title: true, requirements: true } },
    profile: {
      columns: {
        full_name: true,
        email: true,
        phone: true,
        portfolio_url: true,
        cover_note: true,
      },
    },
    resume: {
      columns: {
        id: true,
        file_name: true,
        size_bytes: true,
        uploaded_at: true,
      },
    },
    screening: true,
  },
} as const;

/** Staff can only record a decline for someone who has an offer. */
export const DECLINE_ONLY_FROM_OFFER =
  'Only an applicant at Offer can be marked Declined. Move them to Rejected instead.';

/** In the activity log when staff record an applicant's answer for them. */
export const DECLINE_RECORDED_DETAIL =
  'Recorded by the team: the applicant turned the offer down outside the app.';

/** Staff can only record an acceptance for someone who has an offer. */
export const HIRE_ONLY_FROM_OFFER =
  'Only an applicant at Offer can be marked Hired.';

/** Hiring, or taking someone back out of Hired, is the manager's call. */
export const HIRED_MANAGER_ONLY =
  'Only a recruitment manager can move an applicant into or out of Hired.';

/** In the activity log when staff record an acceptance for the applicant. */
export const ACCEPT_RECORDED_DETAIL =
  'Recorded by the team: the applicant accepted the offer outside the app.';

/** Applying needs a confirmed email; the apply page shows this. */
export const EMAIL_NOT_CONFIRMED =
  'Confirm your email before applying. Check your inbox for the link, or ask for a new one.';

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);
  /** When each application last messaged the team, to stop flooding. */
  private readonly contactTimes = new Map<number, number[]>();

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Every application the user may see, newest first, for the staff
   * Applications page: managers get all of them, recruiters only those for
   * postings they are assigned to. `my_rating` is the user's own rating.
   */
  async list(user: AuthUser): Promise<ApplicationListItem[]> {
    const postingIds = await visiblePostingIds(this.db, user);
    // A recruiter with no assignments sees nobody, not everyone.
    if (postingIds?.length === 0) return [];

    const [rows, reviews] = await Promise.all([
      this.db.query.applications.findMany({
        ...listQuery,
        where: postingIds
          ? inArray(applications.job_posting_id, postingIds)
          : undefined,
        orderBy: [desc(applications.submitted_at), desc(applications.id)],
      }),
      this.reviewMaps(user.id),
    ]);
    return this.withRecommendations(
      await this.withInterviews(
        rows.flatMap((row) => {
          const item = toListItem(row, reviews);
          return item ? [item] : [];
        }),
      ),
    );
  }

  /**
   * One application, for the applicant profile page. Recruiters get 404 for
   * postings they are not assigned to, the same as a missing application.
   */
  async findOne(id: number, user: AuthUser): Promise<ApplicationListItem> {
    const row = await this.db.query.applications.findFirst({
      ...listQuery,
      where: eq(applications.id, id),
    });
    if (!row || !(await canSeePosting(this.db, user, row.job_posting_id))) {
      throw new NotFoundException('Application not found.');
    }
    const item = toListItem(row, await this.reviewMaps(user.id, [id]));
    if (!item) throw new NotFoundException('Application not found.');
    const [withNext] = await this.withRecommendations(
      await this.withInterviews([item]),
    );
    return withNext;
  }

  /** Ratings and note counts, one query each, for all or some applications. */
  private async reviewMaps(
    userId: number,
    ids?: readonly number[],
  ): Promise<ReviewMaps> {
    const [averages, mine, notes, since] = await Promise.all([
      ratingAverages(this.db, ids),
      userRatings(this.db, userId, ids),
      noteCounts(this.db, ids),
      stageSinceMap(this.db, ids),
    ]);
    return { averages, mine, notes, since };
  }

  /**
   * The applications sent with this email, newest first, for the
   * applicant's My Applications page. Applications have no user id, so they
   * are matched on the profile email, ignoring letter case.
   */
  async listMine(applicant: AuthUser): Promise<MyApplicationItem[]> {
    const email = await confirmedEmail(this.db, applicant);
    if (!email) return [];
    const rows = await this.db
      .select(MINE_COLUMNS)
      .from(applications)
      .innerJoin(
        applicantProfiles,
        eq(applicantProfiles.application_id, applications.id),
      )
      .innerJoin(jobPostings, eq(jobPostings.id, applications.job_posting_id))
      .where(sentWith(email))
      .orderBy(desc(applications.submitted_at), desc(applications.id));
    return this.withInterviews(rows.map(toMyApplication));
  }

  /**
   * The applicant accepts or declines their offer. Declining moves the
   * application to Declined; accepting moves it to Hired.
   * Only their own application (matched on email, like listMine), and only
   * once while it's at Offer. Emails the applicant and the hiring team.
   */
  async respondToOffer(
    id: number,
    applicant: AuthUser,
    response: OfferResponse,
  ): Promise<MyApplicationItem> {
    const email = await this.ownEmail(applicant);
    const current = await this.findMine(id, email);
    if (current.kanban_stage === 'Hired') {
      throw new ConflictException(OFFER_CLOSED_MESSAGES.accepted);
    }
    if (current.kanban_stage === 'Declined') {
      throw new ConflictException(OFFER_CLOSED_MESSAGES.declined);
    }
    if (current.kanban_stage !== 'Offer') {
      throw new ConflictException(OFFER_CLOSED_MESSAGES.notOffer);
    }
    if (response === 'accepted') {
      const [accepted] = await this.db
        .select({ title: jobPostings.title })
        .from(applications)
        .innerJoin(
          applicantProfiles,
          eq(applicantProfiles.application_id, applications.id),
        )
        .innerJoin(jobPostings, eq(jobPostings.id, applications.job_posting_id))
        .where(and(sentWith(email), eq(applications.kanban_stage, 'Hired')))
        .limit(1);
      if (accepted) {
        throw new ConflictException(alreadyAcceptedMessage(accepted.title));
      }
    }

    const now = new Date();
    const declinedOthers = await this.db.transaction(async (tx) => {
      // Only if it is still an open offer, so two clicks, two offers
      // accepted at once, or a move by the team can't both win.
      const [updated] = await tx
        .update(applications)
        .set({
          offer_response: response,
          offer_responded_at: now,
          kanban_stage: response === 'accepted' ? 'Hired' : 'Declined',
        })
        .where(
          and(
            eq(applications.id, id),
            eq(applications.kanban_stage, 'Offer'),
            isNull(applications.offer_response),
          ),
        )
        .returning({ id: applications.id });
      if (!updated) {
        throw new ConflictException(
          'This offer changed while you were answering. Refresh and try again.',
        );
      }
      if (response !== 'accepted') return [];
      // Taking one offer turns down their other open offers.
      const mine = tx
        .select({ id: applicantProfiles.application_id })
        .from(applicantProfiles)
        .where(sentWith(email));
      return tx
        .update(applications)
        .set({
          offer_response: 'declined',
          offer_responded_at: now,
          kanban_stage: 'Declined',
        })
        .where(
          and(
            inArray(applications.id, mine),
            ne(applications.id, id),
            eq(applications.kanban_stage, 'Offer'),
            isNull(applications.offer_response),
          ),
        )
        .returning({ id: applications.id });
    });

    void this.notifications.offerResponded(id, response);
    await recordEvent(this.db, {
      applicationId: id,
      type: response === 'accepted' ? 'offer_accepted' : 'offer_declined',
      actor: null,
      actorName: 'Applicant',
      fromStage: 'Offer',
      toStage: response === 'accepted' ? 'Hired' : 'Declined',
    });
    for (const other of declinedOthers) {
      void this.notifications.offerResponded(other.id, 'declined');
      await recordEvent(this.db, {
        applicationId: other.id,
        type: 'offer_declined',
        actor: null,
        actorName: 'Applicant',
        fromStage: 'Offer',
        toStage: 'Declined',
        detail: 'Declined automatically when they accepted another offer.',
      });
    }
    const [item] = await this.withInterviews([
      toMyApplication(await this.findMine(id, email)),
    ]);
    return item;
  }

  /**
   * The applicant writes to the hiring team about an offer they answered,
   * e.g. to change their mind or ask about the start date. Emailed to the
   * team with replies going to the applicant; waits so the applicant knows
   * it went through.
   */
  async contactTeam(id: number, applicant: AuthUser, message: string) {
    const current = await this.findMine(id, await this.ownEmail(applicant));
    if (!current.offer_response) {
      throw new ConflictException(CONTACT_MESSAGES.notYet);
    }
    const now = Date.now();
    const recent = (this.contactTimes.get(id) ?? []).filter(
      (t: number) => now - t < HOUR_MS,
    );
    if (recent.length >= CONTACT_LIMIT_PER_HOUR) {
      throw new HttpException(
        CONTACT_MESSAGES.tooMany,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    try {
      await this.notifications.contactTeam(
        id,
        message,
        toMyApplication(current).status,
      );
    } catch (err) {
      this.logger.error(
        `Application ${id}: applicant message not sent. ` +
          (err instanceof Error ? err.message : String(err)),
      );
      throw new ServiceUnavailableException(CONTACT_MESSAGES.failed);
    }
    this.contactTimes.set(id, [...recent, now]);
    await recordEvent(this.db, {
      applicationId: id,
      type: 'applicant_message',
      actor: null,
      actorName: 'Applicant',
      detail: message.length > 280 ? `${message.slice(0, 277)}…` : message,
    });
  }

  /** Adds each application's next interview, in one query. */
  private async withInterviews<T extends { id: number }>(
    items: T[],
  ): Promise<(T & { next_interview: ApplicantInterview | null })[]> {
    const next = await this.nextInterviews(items.map((i: T) => i.id));
    return items.map((item: T) => ({
      ...item,
      next_interview: next.get(item.id) ?? null,
    }));
  }

  /** Adds each application's latest offer recommendation. */
  private async withRecommendations<T extends { id: number }>(
    items: T[],
  ): Promise<(T & { offer_recommendation: RecommendationView | null })[]> {
    const latest = await latestRecommendations(
      this.db,
      items.map((i: T) => i.id),
    );
    return items.map((item: T) => ({
      ...item,
      offer_recommendation: latest.get(item.id) ?? null,
    }));
  }

  /** Each application's next interview that isn't cancelled or over. */
  private async nextInterviews(
    ids: number[],
  ): Promise<Map<number, ApplicantInterview>> {
    const next = new Map<number, ApplicantInterview>();
    if (!ids.length) return next;
    const since = new Date(Date.now() - ENDED_GRACE_MS);
    const rows = await this.db
      .select({
        application_id: interviews.application_id,
        id: interviews.id,
        scheduled_at: interviews.scheduled_at,
        duration_minutes: interviews.duration_minutes,
        mode: interviews.mode,
        location: interviews.location,
        meeting_url: interviews.meeting_url,
        notes: interviews.notes,
      })
      .from(interviews)
      .where(
        and(
          inArray(interviews.application_id, ids),
          isNull(interviews.cancelled_at),
          gte(interviews.scheduled_at, since),
        ),
      )
      .orderBy(asc(interviews.scheduled_at));
    for (const { application_id, ...interview } of rows) {
      if (!next.has(application_id)) next.set(application_id, interview);
    }
    return next;
  }

  /** One of the applicant's own applications; 404 for anyone else's. */
  /** The applicant's confirmed email; 404 until they confirm it. */
  private async ownEmail(applicant: AuthUser): Promise<string> {
    const email = await confirmedEmail(this.db, applicant);
    if (!email) throw new NotFoundException('Application not found.');
    return email;
  }

  private async findMine(id: number, email: string) {
    const [row] = await this.db
      .select(MINE_COLUMNS)
      .from(applications)
      .innerJoin(
        applicantProfiles,
        eq(applicantProfiles.application_id, applications.id),
      )
      .innerJoin(jobPostings, eq(jobPostings.id, applications.job_posting_id))
      .where(and(eq(applications.id, id), sentWith(email)));
    // Someone else's application looks the same as a missing one.
    if (!row) throw new NotFoundException('Application not found.');
    return row;
  }

  /** The activity log for one application. Same access as findOne. */
  async activity(id: number, user: AuthUser) {
    const app = await this.db.query.applications.findFirst({
      where: eq(applications.id, id),
      columns: { id: true, job_posting_id: true, submitted_at: true },
    });
    if (!app || !(await canSeePosting(this.db, user, app.job_posting_id))) {
      throw new NotFoundException('Application not found.');
    }
    return withAppliedEntry(await listEvents(this.db, id), app);
  }

  /**
   * Moves several applicants to one stage, one at a time, each exactly like
   * a single move (same rules, same emails, logged). One that can't move
   * doesn't stop the rest; the result says what happened to each.
   */
  async bulkUpdateStage(
    ids: number[],
    kanban_stage: KanbanStage,
    user: AuthUser,
    reason?: RejectReason,
  ): Promise<BulkMoveResult[]> {
    const results: BulkMoveResult[] = [];
    for (const id of ids) {
      try {
        const updated = await this.updateStage(id, kanban_stage, user, reason);
        results.push({ id, ok: true, kanban_stage: updated.kanban_stage });
      } catch (err) {
        results.push({
          id,
          ok: false,
          error:
            err instanceof HttpException
              ? errorText(err)
              : 'Something went wrong. Try again.',
        });
      }
    }
    return results;
  }

  /**
   * Moves an application to another pipeline stage (API spec IV.B), and
   * emails the applicant when it moves to Interview, Offer, or Rejected.
   */
  async updateStage(
    id: number,
    kanban_stage: KanbanStage,
    user: AuthUser,
    reason?: RejectReason,
  ) {
    const current = await this.db.query.applications.findFirst({
      where: eq(applications.id, id),
      columns: { kanban_stage: true, job_posting_id: true },
    });
    if (!current) throw new NotFoundException('Application not found.');
    if (!(await canSeePosting(this.db, user, current.job_posting_id))) {
      throw new ForbiddenException(
        'You can only move applicants on job postings you are assigned to.',
      );
    }
    // Recruiters do the day-to-day moves; making an offer is the manager's
    // call.
    if (user.role === 'recruiter' && kanban_stage === 'Offer') {
      throw new ForbiddenException(
        'Only a recruitment manager can make an offer.',
      );
    }
    // Declined means the applicant turned the offer down. Usually they do
    // it themselves; staff can record it when they were told by phone or
    // email. Anyone else is Rejected.
    const isMove = current.kanban_stage !== kanban_stage;
    const recordsDecline = isMove && kanban_stage === 'Declined';
    if (recordsDecline && current.kanban_stage !== 'Offer') {
      throw new ForbiddenException(DECLINE_ONLY_FROM_OFFER);
    }
    // Hired usually comes from the applicant accepting; a manager can record
    // it when they accepted by phone or email, and can undo it.
    const recordsAccept = isMove && kanban_stage === 'Hired';
    if (
      isMove &&
      user.role === 'recruiter' &&
      (kanban_stage === 'Hired' || current.kanban_stage === 'Hired')
    ) {
      throw new ForbiddenException(HIRED_MANAGER_ONLY);
    }
    if (recordsAccept && current.kanban_stage !== 'Offer') {
      throw new ForbiddenException(HIRE_ONLY_FROM_OFFER);
    }

    const [updated] = await this.db
      .update(applications)
      // A new stage means any earlier answer to an offer no longer applies,
      // so a reopened offer can be answered again.
      .set(
        recordsDecline || recordsAccept
          ? {
              kanban_stage,
              offer_response: recordsAccept
                ? ('accepted' as const)
                : ('declined' as const),
              offer_responded_at: new Date(),
            }
          : isMove
            ? { kanban_stage, offer_response: null, offer_responded_at: null }
            : { kanban_stage },
      )
      .where(eq(applications.id, id))
      .returning({
        id: applications.id,
        kanban_stage: applications.kanban_stage,
        updated_at: applications.updated_at,
      });
    if (!updated) throw new NotFoundException('Application not found.');
    // An open offer recommendation is settled by any move: a manager moving
    // them to Offer approves it; any other move makes it moot.
    if (isMove) {
      const isOffer = kanban_stage === 'Offer';
      await this.db
        .update(offerRecommendations)
        .set({
          status: isOffer ? 'approved' : 'withdrawn',
          decided_by: isOffer ? user.id : null,
          decided_at: new Date(),
        })
        .where(
          and(
            eq(offerRecommendations.application_id, id),
            eq(offerRecommendations.status, 'pending'),
          ),
        );
    }
    // Out of the pipeline: upcoming interviews are off. The rejection email
    // already tells the applicant, so no separate cancel email.
    if (isMove && CLOSED_STAGES.includes(kanban_stage)) {
      await this.db
        .update(interviews)
        .set({ cancelled_at: new Date() })
        .where(
          and(
            eq(interviews.application_id, id),
            isNull(interviews.cancelled_at),
            gte(interviews.scheduled_at, new Date()),
          ),
        );
    }
    if (recordsDecline) {
      await recordEvent(this.db, {
        applicationId: id,
        type: 'offer_declined',
        actor: user,
        fromStage: 'Offer',
        toStage: 'Declined',
        detail: DECLINE_RECORDED_DETAIL,
      });
      // The applicant gets it in writing; the rest of the team is told too.
      void this.notifications.offerResponded(id, 'declined', true);
      return updated;
    }
    if (recordsAccept) {
      await recordEvent(this.db, {
        applicationId: id,
        type: 'offer_accepted',
        actor: user,
        fromStage: 'Offer',
        toStage: 'Hired',
        detail: ACCEPT_RECORDED_DETAIL,
      });
      void this.notifications.offerResponded(id, 'accepted', true);
      return updated;
    }
    // Saving the same stage again must not email the applicant twice.
    if (isMove) {
      const eventId = await recordEvent(this.db, {
        applicationId: id,
        type: 'stage_changed',
        actor: user,
        fromStage: current.kanban_stage,
        toStage: kanban_stage,
        detail: moveDetail(
          kanban_stage === 'Rejected' ? (reason ?? null) : null,
        ),
      });
      // Not awaited: the log says "emailed" only once the email is sent.
      void this.notifications
        .stageChanged(id, kanban_stage)
        .then((outcome) => noteEmail(this.db, eventId, outcome));
    }
    return updated;
  }

  /**
   * Saves the application and the candidate's profile together, so there is
   * never an application without contact details.
   */
  async submit(
    {
      job_posting_id,
      accepted_privacy: _agreed,
      ...details
    }: CreateApplicationDto,
    applicant: AuthUser,
  ) {
    // Always the account's email, so My applications finds it and one
    // person can't apply twice to the same posting.
    const profile = { ...details, email: applicant.email.toLowerCase() };
    // Updates go to this email, so it must really be theirs.
    const account = await this.db.query.users.findFirst({
      where: eq(users.id, applicant.id),
      columns: { email_verified_at: true },
    });
    if (!account?.email_verified_at) {
      throw new ForbiddenException(EMAIL_NOT_CONFIRMED);
    }
    const posting = await this.db.query.jobPostings.findFirst({
      where: eq(jobPostings.id, job_posting_id),
      columns: { id: true, status: true },
    });
    if (!posting) throw new NotFoundException('Job posting not found.');
    if (posting.status !== 'open') {
      throw new BadRequestException(
        'This position is no longer accepting applications.',
      );
    }

    const application = await this.db.transaction(async (tx) => {
      // One submit at a time per posting and email, so a double-click can't
      // slip two applications past the check below. Released at commit.
      await tx.execute(
        sql`select pg_advisory_xact_lock(${job_posting_id}, hashtext(${profile.email}))`,
      );
      const [duplicate] = await tx
        .select({ id: applications.id })
        .from(applications)
        .innerJoin(
          applicantProfiles,
          eq(applicantProfiles.application_id, applications.id),
        )
        .where(
          and(
            eq(applications.job_posting_id, job_posting_id),
            eq(applicantProfiles.email, profile.email),
          ),
        )
        .limit(1);
      if (duplicate) {
        throw new ConflictException(
          'You have already applied for this position with this email.',
        );
      }

      const [created] = await tx
        .insert(applications)
        .values({ job_posting_id })
        .returning({
          id: applications.id,
          job_posting_id: applications.job_posting_id,
          kanban_stage: applications.kanban_stage,
          submitted_at: applications.submitted_at,
        });
      await tx
        .insert(applicantProfiles)
        .values({ application_id: created.id, ...profile });
      return created;
    });
    void this.notifications.applicationReceived(application.id);
    await recordEvent(this.db, {
      applicationId: application.id,
      type: 'applied',
      actor: null,
      actorName: 'Applicant',
      toStage: 'Applied',
      // The DTO only lets this through when the box was ticked.
      detail: 'Agreed to the privacy notice.',
    });

    return application;
  }
}

/** An application as read with `listQuery`. */
type ListRow = Omit<
  ApplicationListItem,
  | 'posting_title'
  | 'full_name'
  | 'email'
  | 'phone'
  | 'portfolio_url'
  | 'cover_note'
  | 'resume'
  | 'screening'
  | 'rating'
  | 'my_rating'
  | 'note_count'
  | 'screening_outdated'
  | 'stage_since'
> & {
  posting: { title: string; requirements: string };
  profile: Pick<
    ApplicationListItem,
    'full_name' | 'email' | 'phone' | 'portfolio_url' | 'cover_note'
  > | null;
  resume: ApplicationListItem['resume'] | undefined;
  screening: AiScreening | null | undefined;
};

function toListItem(
  { posting, profile, resume, screening, ...row }: ListRow,
  { averages, mine, notes, since }: ReviewMaps,
): ApplicationListItem | null {
  // Applying saves the profile in the same transaction, so every row has one.
  if (!profile) return null;
  return {
    ...row,
    posting_title: posting.title,
    ...profile,
    resume: resume ?? null,
    screening: screening ?? null,
    screening_outdated: isScoreOutdated(
      screening ?? null,
      posting.requirements,
    ),
    stage_since: since.get(row.id) ?? row.submitted_at,
    rating: averages.get(row.id) ?? NO_RATINGS,
    my_rating: mine.get(row.id) ?? null,
    note_count: notes.get(row.id) ?? 0,
  };
}

/** A row from listMine or findMine, as the applicant sees it. */
function toMyApplication({
  kanban_stage,
  offer_response,
  ...row
}: {
  id: number;
  job_posting_id: number;
  posting_title: string;
  posting_department: string;
  posting_location: string;
  posting_description: string;
  posting_requirements: string;
  posting_salary_min: number | null;
  posting_salary_max: number | null;
  posting_employment_type: EmploymentType | null;
  posting_work_setup: WorkSetup | null;
  submitted_at: Date;
  kanban_stage: KanbanStage;
  offer_response: OfferResponse | null;
  offer_responded_at: Date | null;
  has_resume: boolean;
}): MyApplicationItem {
  return {
    ...row,
    status: applicantStatus(kanban_stage),
    can_respond: kanban_stage === 'Offer' && offer_response === null,
    next_interview: null,
  };
}

/** What happened to one applicant in a bulk move. */
export type BulkMoveResult =
  | { id: number; ok: true; kanban_stage: KanbanStage }
  | { id: number; ok: false; error: string };

/** The message an HTTP error would have shown. */
function errorText(err: HttpException): string {
  const body = err.getResponse();
  if (typeof body === 'string') return body;
  const message = (body as { message?: unknown }).message;
  return Array.isArray(message)
    ? message.join(' ')
    : String(message ?? err.message);
}
