import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNull,
  notInArray,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AuthUser } from '../common/types/auth-user.js';
import { DB, type Database } from '../database/database.module.js';
import {
  applicantProfiles,
  applicationEvents,
  applicationRatings,
  applications,
  FINISHED_STAGES,
  jobPostings,
  offerRecommendations,
  users,
} from '../database/schema.js';
import { STUCK_DAYS } from '../applications/pipeline-timing.js';
import { REASON_PATTERN } from '../applications/reject-reasons.js';
import { assignedPostingIds } from '../job-assignments/posting-access.js';
import {
  buildSummary,
  type DashboardSummary,
  NEW_WINDOW_DAYS,
  WAITING_OFFERS_SHOWN,
  type UnansweredOffer,
  type WaitingOffer,
} from './dashboard-summary.js';

/**
 * Recruiter dashboard numbers (WBS 4.5.4.1). Managers see every posting;
 * recruiters only see the postings they are assigned to.
 */
@Injectable()
export class DashboardService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async summary(user: AuthUser): Promise<DashboardSummary> {
    const isManager = user.role === 'manager';
    const scope = isManager ? 'all' : 'assigned';
    const postingIds = isManager
      ? null
      : await assignedPostingIds(this.db, user.id);

    // A recruiter with no assignments sees zeros, not everyone's numbers.
    if (postingIds?.length === 0) {
      return buildSummary({
        scope,
        postings: [],
        stageRows: [],
        awaitingYourRating: 0,
      });
    }

    const inScope = (column: typeof applications.job_posting_id) =>
      postingIds ? inArray(column, postingIds) : undefined;

    const [
      postings,
      stageRows,
      awaitingYourRating,
      waiting,
      unanswered,
      stuck,
      rejectReasons,
    ] = await Promise.all([
      this.db
        .select({
          id: jobPostings.id,
          title: jobPostings.title,
          department: jobPostings.department,
          status: jobPostings.status,
        })
        .from(jobPostings)
        .where(postingIds ? inArray(jobPostings.id, postingIds) : undefined),
      this.stageCounts(inScope(applications.job_posting_id)),
      this.awaitingRating(user.id, inScope(applications.job_posting_id)),
      this.pendingRecommendations(inScope(applications.job_posting_id)),
      this.unansweredOffers(inScope(applications.job_posting_id)),
      this.stuckCount(inScope(applications.job_posting_id)),
      this.rejectReasons(inScope(applications.job_posting_id)),
    ]);

    return buildSummary({
      scope,
      postings,
      stageRows,
      awaitingYourRating,
      offersToApprove: waiting.count,
      waitingOffers: waiting.rows,
      offersUnanswered: unanswered.count,
      unansweredOffers: unanswered.rows,
      stuck,
      rejectReasons,
    });
  }

  /**
   * Offer recommendations still waiting for a manager: how many, and the
   * longest-waiting few with who recommended them and why.
   */
  private async pendingRecommendations(
    where: SQL | undefined,
  ): Promise<{ count: number; rows: WaitingOffer[] }> {
    const pending = and(eq(offerRecommendations.status, 'pending'), where);
    const [[total], rows] = await Promise.all([
      this.db
        .select({ n: count() })
        .from(offerRecommendations)
        .innerJoin(
          applications,
          eq(applications.id, offerRecommendations.application_id),
        )
        .where(pending),
      this.db
        .select({
          application_id: applications.id,
          full_name: applicantProfiles.full_name,
          posting_title: jobPostings.title,
          first_name: users.first_name,
          last_name: users.last_name,
          note: offerRecommendations.note,
          recommended_at: offerRecommendations.created_at,
        })
        .from(offerRecommendations)
        .innerJoin(
          applications,
          eq(applications.id, offerRecommendations.application_id),
        )
        .innerJoin(
          applicantProfiles,
          eq(applicantProfiles.application_id, applications.id),
        )
        .innerJoin(jobPostings, eq(jobPostings.id, applications.job_posting_id))
        .leftJoin(users, eq(users.id, offerRecommendations.recommended_by))
        .where(pending)
        .orderBy(
          asc(offerRecommendations.created_at),
          asc(offerRecommendations.id),
        )
        .limit(WAITING_OFFERS_SHOWN),
    ]);
    return {
      count: total?.n ?? 0,
      rows: rows.map(({ first_name, last_name, ...row }) => ({
        ...row,
        recommended_by:
          first_name === null
            ? null
            : `${first_name} ${last_name ?? ''}`.trim(),
      })),
    };
  }

  /**
   * Offers the applicant hasn't answered: how many, and the longest-waiting
   * few, so the team knows whom to follow up with.
   */
  private async unansweredOffers(
    where: SQL | undefined,
  ): Promise<{ count: number; rows: UnansweredOffer[] }> {
    const open = and(
      sql`${applications.kanban_stage}::text = 'Offer'`,
      isNull(applications.offer_response),
      where,
    );
    // When they last moved into Offer; the row's last update if unlogged.
    const offeredAt = sql<Date>`coalesce((
      select max(${applicationEvents.created_at}) from ${applicationEvents}
      where ${applicationEvents.application_id} = ${applications.id}
        and ${applicationEvents.to_stage}::text = 'Offer'
    ), ${applications.updated_at})`.mapWith(applications.updated_at);
    const [[total], rows] = await Promise.all([
      this.db.select({ n: count() }).from(applications).where(open),
      this.db
        .select({
          application_id: applications.id,
          full_name: applicantProfiles.full_name,
          posting_title: jobPostings.title,
          offered_at: offeredAt,
        })
        .from(applications)
        .innerJoin(
          applicantProfiles,
          eq(applicantProfiles.application_id, applications.id),
        )
        .innerJoin(jobPostings, eq(jobPostings.id, applications.job_posting_id))
        .where(open)
        .orderBy(asc(offeredAt), asc(applications.id))
        .limit(WAITING_OFFERS_SHOWN),
    ]);
    return { count: total?.n ?? 0, rows };
  }

  /**
   * Applicants still in the running who've been in the same stage for over
   * STUCK_DAYS days (an offer they've answered doesn't count).
   */
  private async stuckCount(where: SQL | undefined): Promise<number> {
    const since = sql`coalesce((
      select max(${applicationEvents.created_at}) from ${applicationEvents}
      where ${applicationEvents.application_id} = ${applications.id}
        and ${applicationEvents.to_stage}::text = ${applications.kanban_stage}::text
    ), ${applications.submitted_at})`;
    const [row] = await this.db
      .select({ n: count() })
      .from(applications)
      .where(
        and(
          where,
          sql`${applications.kanban_stage}::text in ('Applied', 'Screening', 'Interview', 'Offer')`,
          sql`(${applications.kanban_stage}::text <> 'Offer' or ${applications.offer_response} is null)`,
          sql`${since} < now() - ${sql.raw(`interval '${STUCK_DAYS} days'`)}`,
        ),
      );
    return row?.n ?? 0;
  }

  /**
   * Why rejected applicants were turned down, from the reasons saved with
   * their moves to Rejected (the pattern is a constant, so it's inlined and
   * the SELECT and GROUP BY match); most common first.
   */
  private async rejectReasons(where: SQL | undefined) {
    const reason = sql<
      string | null
    >`substring(${applicationEvents.detail} from ${sql.raw(`'${REASON_PATTERN}'`)})`;
    const rows = await this.db
      .select({ reason, count: count() })
      .from(applicationEvents)
      .innerJoin(
        applications,
        eq(applications.id, applicationEvents.application_id),
      )
      .where(
        and(
          where,
          eq(applicationEvents.type, 'stage_changed'),
          sql`${applicationEvents.to_stage}::text = 'Rejected'`,
          sql`${applications.kanban_stage}::text = 'Rejected'`,
        ),
      )
      .groupBy(reason);
    return rows
      .flatMap((r) => (r.reason ? [{ reason: r.reason, count: r.count }] : []))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  }

  /** Applicants per posting and stage, and how many applied this week. */
  private stageCounts(where: SQL | undefined) {
    const since = sql.raw(`now() - interval '${NEW_WINDOW_DAYS} days'`);
    return this.db
      .select({
        job_posting_id: applications.job_posting_id,
        kanban_stage: applications.kanban_stage,
        count: count(),
        new_count:
          sql<number>`count(*) filter (where ${applications.submitted_at} >= ${since})`.mapWith(
            Number,
          ),
      })
      .from(applications)
      .where(where)
      .groupBy(applications.job_posting_id, applications.kanban_stage);
  }

  /** Applicants still in the running that this user hasn't rated. */
  private async awaitingRating(
    userId: number,
    where: SQL | undefined,
  ): Promise<number> {
    const [row] = await this.db
      .select({ count: count() })
      .from(applications)
      .leftJoin(
        applicationRatings,
        and(
          eq(applicationRatings.application_id, applications.id),
          eq(applicationRatings.user_id, userId),
        ),
      )
      .where(
        and(
          where,
          // Compared as text so this works even before migrations 0010
          // and 0018 add 'Declined' and 'Hired' to the database's stage list.
          notInArray(sql<string>`${applications.kanban_stage}::text`, [
            ...FINISHED_STAGES,
          ]),
          isNull(applicationRatings.id),
        ),
      );
    return row?.count ?? 0;
  }
}
