import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, lt, type SQL } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module.js';
import {
  applicantProfiles,
  applicationEvents,
  applications,
  type ApplicationEventType,
  jobPostings,
  type KanbanStage,
} from '../database/schema.js';
import {
  ACTIVITY_PAGE_SIZE,
  type ActivityQuery,
} from './activity-query.dto.js';

/** One row of the system-wide activity log. */
export type ActivityRow = {
  id: number;
  type: ApplicationEventType;
  actor_id: number | null;
  actor_name: string | null;
  from_stage: KanbanStage | null;
  to_stage: KanbanStage | null;
  detail: string | null;
  created_at: Date;
  application_id: number;
  applicant_name: string;
  posting_id: number;
  posting_title: string;
};

/** Most rows one CSV download holds; narrow the dates for older ones. */
export const EXPORT_LIMIT = 5000;

export type ActivityPage = {
  events: ActivityRow[];
  /** Send as `before` for older rows; null when there are no more. */
  next_before: number | null;
};

/** The start of a day in Philippine time, e.g. "2026-12-03" → 2026-12-02T16:00Z. */
export const phDayStart = (day: string): Date =>
  new Date(`${day}T00:00:00+08:00`);

/** The filters as SQL, ANDed together. */
export function activityFilters(q: ActivityQuery): SQL | undefined {
  const parts: (SQL | undefined)[] = [
    q.actor_id ? eq(applicationEvents.actor_id, q.actor_id) : undefined,
    q.posting_id ? eq(applications.job_posting_id, q.posting_id) : undefined,
    q.type ? eq(applicationEvents.type, q.type) : undefined,
    q.from ? gte(applicationEvents.created_at, phDayStart(q.from)) : undefined,
    q.to
      ? lt(
          applicationEvents.created_at,
          new Date(phDayStart(q.to).getTime() + 24 * 60 * 60 * 1000),
        )
      : undefined,
    q.before ? lt(applicationEvents.id, q.before) : undefined,
  ];
  return and(...parts);
}

/**
 * The activity log across every applicant, newest first (managers only):
 * who moved, emailed, scheduled, or recommended whom, and when.
 */
@Injectable()
export class ActivityService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(query: ActivityQuery): Promise<ActivityPage> {
    const limit = query.limit ?? ACTIVITY_PAGE_SIZE;
    // One extra row says whether there's another page.
    const rows = await this.rows(activityFilters(query), limit + 1);
    const events = rows.slice(0, limit);
    return {
      events,
      next_before: rows.length > limit ? events[events.length - 1].id : null,
    };
  }

  /**
   * Everything the filters match, newest first, for the CSV download, up
   * to EXPORT_LIMIT rows. `left_out` is true when there were more.
   */
  async exportRows(
    query: ActivityQuery,
  ): Promise<{ rows: ActivityRow[]; left_out: boolean }> {
    const filters = activityFilters({ ...query, before: undefined });
    const rows = await this.rows(filters, EXPORT_LIMIT + 1);
    return {
      rows: rows.slice(0, EXPORT_LIMIT),
      left_out: rows.length > EXPORT_LIMIT,
    };
  }

  private rows(where: SQL | undefined, limit: number): Promise<ActivityRow[]> {
    return this.db
      .select({
        id: applicationEvents.id,
        type: applicationEvents.type,
        actor_id: applicationEvents.actor_id,
        actor_name: applicationEvents.actor_name,
        from_stage: applicationEvents.from_stage,
        to_stage: applicationEvents.to_stage,
        detail: applicationEvents.detail,
        created_at: applicationEvents.created_at,
        application_id: applications.id,
        applicant_name: applicantProfiles.full_name,
        posting_id: jobPostings.id,
        posting_title: jobPostings.title,
      })
      .from(applicationEvents)
      .innerJoin(
        applications,
        eq(applications.id, applicationEvents.application_id),
      )
      .innerJoin(
        applicantProfiles,
        eq(applicantProfiles.application_id, applications.id),
      )
      .innerJoin(jobPostings, eq(jobPostings.id, applications.job_posting_id))
      .where(where)
      .orderBy(desc(applicationEvents.id))
      .limit(limit);
  }
}
