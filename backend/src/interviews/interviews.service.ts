import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, gt, isNull, lt, ne, or } from 'drizzle-orm';
import type { AuthUser } from '../common/types/auth-user.js';
import { DB, type Database } from '../database/database.module.js';
import {
  applicantProfiles,
  applications,
  type Interview,
  interviews,
  type KanbanStage,
} from '../database/schema.js';
import { noteEmail, recordEvent } from '../activity/activity.js';
import { canSeePosting } from '../job-assignments/posting-access.js';
import { formatInterviewTime } from './interview-time.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  INTERVIEW_MAX_MINUTES,
  type ScheduleInterviewDto,
  type UpdateInterviewDto,
} from './dto/schedule-interview.dto.js';

/** How far ahead an interview can be booked. */
const MAX_DAYS_AHEAD = 365;
const DAY_MS = 86_400_000;

/** Stages an interview can be scheduled from; it moves them to Interview. */
const SCHEDULABLE_STAGES: readonly KanbanStage[] = [
  'Applied',
  'Screening',
  'Interview',
];

export const INTERVIEW_MESSAGES = {
  notSchedulable:
    'Interviews can only be scheduled before an offer. Move the applicant back to Screening or Interview first.',
  past: 'Pick a time in the future.',
  tooFar: `Pick a time within the next ${MAX_DAYS_AHEAD} days.`,
  needsAddress: 'Enter the address for an in-person interview.',
  needsLink: 'Enter the meeting link for an online interview.',
  cancelled: 'This interview was cancelled. Schedule a new one instead.',
  notFound: 'Interview not found.',
} as const;

/** What the place fields must hold for each kind of interview. */
type Place = Pick<Interview, 'mode' | 'location' | 'meeting_url'>;

/**
 * Interviews for an application (staff only): schedule, reschedule, and
 * cancel. Each change emails the applicant with an "Add to calendar" file.
 * Recruiters only work on the postings they are assigned to.
 */
@Injectable()
export class InterviewsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly notifications: NotificationsService,
  ) {}

  /** Every interview, soonest first, cancelled ones included for history. */
  async list(applicationId: number, user: AuthUser): Promise<Interview[]> {
    await this.application(applicationId, user);
    return this.db
      .select()
      .from(interviews)
      .where(eq(interviews.application_id, applicationId))
      .orderBy(asc(interviews.scheduled_at), asc(interviews.id));
  }

  /**
   * Books an interview and moves the applicant to Interview if they aren't
   * there yet. Sends one email with the details (not the plain "moved to
   * Interview" one).
   */
  async schedule(
    applicationId: number,
    dto: ScheduleInterviewDto,
    user: AuthUser,
  ): Promise<{ interview: Interview; kanban_stage: KanbanStage }> {
    const app = await this.application(applicationId, user);
    if (!SCHEDULABLE_STAGES.includes(app.kanban_stage)) {
      throw new ConflictException(INTERVIEW_MESSAGES.notSchedulable);
    }
    const start = checkTime(dto.scheduled_at);
    const place = checkPlace({
      mode: dto.mode,
      location: dto.location ?? null,
      meeting_url: dto.meeting_url ?? null,
    });
    const minutes = dto.duration_minutes ?? 60;
    if (!dto.allow_overlap) {
      await this.refuseOverlap(start, minutes, applicationId, user);
    }

    const interview = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(interviews)
        .values({
          application_id: applicationId,
          scheduled_at: start,
          duration_minutes: minutes,
          ...place,
          notes: dto.notes ?? null,
          created_by: user.id,
        })
        .returning();
      if (app.kanban_stage !== 'Interview') {
        await tx
          .update(applications)
          .set({
            kanban_stage: 'Interview',
            offer_response: null,
            offer_responded_at: null,
          })
          .where(eq(applications.id, applicationId));
      }
      return created;
    });
    if (app.kanban_stage !== 'Interview') {
      await recordEvent(this.db, {
        applicationId,
        type: 'stage_changed',
        actor: user,
        fromStage: app.kanban_stage,
        toStage: 'Interview',
        detail: 'Moved while scheduling an interview.',
      });
    }
    const eventId = await recordEvent(this.db, {
      applicationId,
      type: 'interview_scheduled',
      actor: user,
      detail: describe(interview),
    });
    // Not awaited: the log says "emailed" only once the email is sent.
    void this.notifications
      .interviewChanged(applicationId, interview, 'scheduled')
      .then((outcome) => noteEmail(this.db, eventId, outcome));
    return { interview, kanban_stage: 'Interview' };
  }

  /**
   * Changes an interview. A new time or place emails the applicant the
   * update and bumps the calendar sequence; notes alone don't email.
   */
  async update(
    applicationId: number,
    interviewId: number,
    dto: UpdateInterviewDto,
    user: AuthUser,
  ): Promise<Interview> {
    await this.application(applicationId, user);
    const current = await this.interview(applicationId, interviewId);
    if (current.cancelled_at) {
      throw new ConflictException(INTERVIEW_MESSAGES.cancelled);
    }
    const start = dto.scheduled_at
      ? checkTime(dto.scheduled_at)
      : current.scheduled_at;
    const mode = dto.mode ?? current.mode;
    // Switching mode drops the other kind's detail.
    const place = checkPlace({
      mode,
      location:
        dto.location !== undefined
          ? dto.location
          : mode === 'in_person'
            ? current.location
            : null,
      meeting_url:
        dto.meeting_url !== undefined
          ? dto.meeting_url
          : mode === 'online'
            ? current.meeting_url
            : null,
    });
    const minutes = dto.duration_minutes ?? current.duration_minutes;
    const isRetimed =
      start.getTime() !== current.scheduled_at.getTime() ||
      minutes !== current.duration_minutes;
    if (isRetimed && !dto.allow_overlap) {
      await this.refuseOverlap(start, minutes, applicationId, user, current.id);
    }
    const isMoved =
      start.getTime() !== current.scheduled_at.getTime() ||
      minutes !== current.duration_minutes ||
      place.mode !== current.mode ||
      place.location !== current.location ||
      place.meeting_url !== current.meeting_url;

    const [updated] = await this.db
      .update(interviews)
      .set({
        scheduled_at: start,
        duration_minutes: minutes,
        ...place,
        notes: dto.notes !== undefined ? dto.notes : current.notes,
        sequence: isMoved ? current.sequence + 1 : current.sequence,
      })
      .where(eq(interviews.id, interviewId))
      .returning();
    if (isMoved) {
      const eventId = await recordEvent(this.db, {
        applicationId,
        type: 'interview_rescheduled',
        actor: user,
        detail: `Now ${describe(updated)}`,
      });
      void this.notifications
        .interviewChanged(applicationId, updated, 'rescheduled')
        .then((outcome) => noteEmail(this.db, eventId, outcome));
    }
    return updated;
  }

  /**
   * 409 with `overlap: true` when the new time overlaps another interview
   * booked by the same staff member or for the same applicant, so the page
   * can ask "Book anyway?". Cancelled ones don't count.
   */
  private async refuseOverlap(
    start: Date,
    minutes: number,
    applicationId: number,
    user: AuthUser,
    exceptId?: number,
  ): Promise<void> {
    const end = new Date(start.getTime() + minutes * 60_000);
    // Anything starting this long before could still be running.
    const earliest = new Date(start.getTime() - INTERVIEW_MAX_MINUTES * 60_000);
    const nearby = await this.db
      .select({
        application_id: interviews.application_id,
        scheduled_at: interviews.scheduled_at,
        duration_minutes: interviews.duration_minutes,
        full_name: applicantProfiles.full_name,
      })
      .from(interviews)
      .leftJoin(
        applicantProfiles,
        eq(applicantProfiles.application_id, interviews.application_id),
      )
      .where(
        and(
          isNull(interviews.cancelled_at),
          exceptId ? ne(interviews.id, exceptId) : undefined,
          or(
            eq(interviews.created_by, user.id),
            eq(interviews.application_id, applicationId),
          ),
          lt(interviews.scheduled_at, end),
          gt(interviews.scheduled_at, earliest),
        ),
      )
      .orderBy(asc(interviews.scheduled_at));
    const clash = nearby.find((i) =>
      overlaps(start, minutes, i.scheduled_at, i.duration_minutes),
    );
    if (clash) {
      throw new ConflictException({
        message: overlapMessage(clash, clash.application_id === applicationId),
        overlap: true,
      });
    }
  }

  /** Calls the interview off and emails the applicant. Kept for history. */
  async cancel(
    applicationId: number,
    interviewId: number,
    user: AuthUser,
  ): Promise<Interview> {
    await this.application(applicationId, user);
    const current = await this.interview(applicationId, interviewId);
    if (current.cancelled_at) return current;
    const [cancelled] = await this.db
      .update(interviews)
      .set({ cancelled_at: new Date(), sequence: current.sequence + 1 })
      .where(
        and(eq(interviews.id, interviewId), isNull(interviews.cancelled_at)),
      )
      .returning();
    if (!cancelled) return this.interview(applicationId, interviewId);
    const eventId = await recordEvent(this.db, {
      applicationId,
      type: 'interview_cancelled',
      actor: user,
      detail: `Was ${describe(cancelled)}`,
    });
    void this.notifications
      .interviewChanged(applicationId, cancelled, 'cancelled')
      .then((outcome) => noteEmail(this.db, eventId, outcome));
    return cancelled;
  }

  /** The application, if this user may work on it. */
  private async application(id: number, user: AuthUser) {
    const app = await this.db.query.applications.findFirst({
      where: eq(applications.id, id),
      columns: { id: true, job_posting_id: true, kanban_stage: true },
    });
    if (!app) throw new NotFoundException('Application not found.');
    if (!(await canSeePosting(this.db, user, app.job_posting_id))) {
      throw new ForbiddenException(
        'You can only schedule interviews on job postings you are assigned to.',
      );
    }
    return app;
  }

  private async interview(applicationId: number, id: number) {
    const row = await this.db.query.interviews.findFirst({
      where: and(
        eq(interviews.id, id),
        eq(interviews.application_id, applicationId),
      ),
    });
    if (!row) throw new NotFoundException(INTERVIEW_MESSAGES.notFound);
    return row;
  }
}

/** A start time in the future, and not absurdly far ahead. */
export function checkTime(iso: string, now = Date.now()): Date {
  const start = new Date(iso);
  if (Number.isNaN(start.getTime())) {
    throw new BadRequestException(INTERVIEW_MESSAGES.past);
  }
  if (start.getTime() <= now) {
    throw new BadRequestException(INTERVIEW_MESSAGES.past);
  }
  if (start.getTime() > now + MAX_DAYS_AHEAD * DAY_MS) {
    throw new BadRequestException(INTERVIEW_MESSAGES.tooFar);
  }
  return start;
}

/** Keeps only the detail the mode needs, and makes sure it's there. */
export function checkPlace(place: Place): Place {
  if (place.mode === 'in_person') {
    if (!place.location?.trim()) {
      throw new BadRequestException(INTERVIEW_MESSAGES.needsAddress);
    }
    return { mode: 'in_person', location: place.location, meeting_url: null };
  }
  if (!place.meeting_url?.trim()) {
    throw new BadRequestException(INTERVIEW_MESSAGES.needsLink);
  }
  return { mode: 'online', location: null, meeting_url: place.meeting_url };
}

/** "Tue, Dec 9, 2026 · 2:00 PM – 3:00 PM (PH time), online." */
/** True when two interviews share any minute (back to back is fine). */
export function overlaps(
  aStart: Date,
  aMinutes: number,
  bStart: Date,
  bMinutes: number,
): boolean {
  const aEnd = aStart.getTime() + aMinutes * 60_000;
  const bEnd = bStart.getTime() + bMinutes * 60_000;
  return aStart.getTime() < bEnd && bStart.getTime() < aEnd;
}

/** "You already have an interview with Ana Cruz then: Tue, Dec 9 …" */
export function overlapMessage(
  clash: {
    scheduled_at: Date;
    duration_minutes: number;
    full_name: string | null;
  },
  isSameApplicant: boolean,
): string {
  const when = formatInterviewTime(clash.scheduled_at, clash.duration_minutes);
  return isSameApplicant
    ? `This applicant already has an interview then: ${when}.`
    : `You already have an interview with ${clash.full_name ?? 'another applicant'} then: ${when}.`;
}

function describe(i: Interview): string {
  const how = i.mode === 'online' ? 'online' : `at ${i.location}`;
  return `${formatInterviewTime(i.scheduled_at, i.duration_minutes)}, ${how}.`;
}
