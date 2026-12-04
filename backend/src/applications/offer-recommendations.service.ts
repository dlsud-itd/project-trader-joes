import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { AuthUser } from '../common/types/auth-user.js';
import { DB, type Database } from '../database/database.module.js';
import {
  applications,
  type OfferRecommendationStatus,
  offerRecommendations,
  users,
} from '../database/schema.js';
import { recordEvent } from '../activity/activity.js';
import { canSeePosting } from '../job-assignments/posting-access.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ApplicationsService } from './applications.service.js';
import {
  latestRecommendations,
  type RecommendationView,
} from './offer-recommendation-view.js';
import type { NotApprovedNext } from './dto/offer-recommendation.dto.js';

export const RECOMMENDATION_MESSAGES = {
  notInterview:
    'You can recommend an offer once the applicant is at Interview.',
  alreadyPending:
    'This applicant already has an offer recommendation waiting for a manager.',
  nonePending: 'There is no offer recommendation waiting on this applicant.',
  notYours: 'Only the recruiter who made the recommendation can withdraw it.',
  changed:
    'This recommendation changed while you were looking. Refresh and try again.',
} as const;

const fullName = (u: { first_name: string; last_name: string }) =>
  `${u.first_name} ${u.last_name}`.trim();

/**
 * Recruiters recommend an offer; managers approve it (which moves the
 * applicant to Offer and emails them) or don't. Nothing here emails the
 * applicant except through the stage moves.
 */
@Injectable()
export class OfferRecommendationsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly applications: ApplicationsService,
    private readonly notifications: NotificationsService,
  ) {}

  latestFor(ids: number[]): Promise<Map<number, RecommendationView>> {
    return latestRecommendations(this.db, ids);
  }

  /** GET: the latest recommendation, or null. */
  async get(id: number, user: AuthUser): Promise<RecommendationView | null> {
    await this.application(id, user);
    return (await this.latestFor([id])).get(id) ?? null;
  }

  /** A recruiter recommends an applicant at Interview. Emails managers. */
  async recommend(
    id: number,
    note: string,
    user: AuthUser,
  ): Promise<RecommendationView> {
    const app = await this.application(id, user);
    if (app.kanban_stage !== 'Interview') {
      throw new ConflictException(RECOMMENDATION_MESSAGES.notInterview);
    }
    try {
      await this.db.insert(offerRecommendations).values({
        application_id: id,
        recommended_by: user.id,
        note,
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException(RECOMMENDATION_MESSAGES.alreadyPending);
      }
      throw err;
    }
    const me = await this.staff(user.id);
    void this.notifications.offerRecommended(
      id,
      me ? fullName(me) : 'A recruiter',
      note,
    );
    await recordEvent(this.db, {
      applicationId: id,
      type: 'offer_recommended',
      actor: user,
      detail: note,
    });
    return (await this.latestFor([id])).get(id)!;
  }

  /** The recruiter who made it takes it back. No emails. */
  async withdraw(id: number, user: AuthUser): Promise<RecommendationView> {
    await this.application(id, user);
    const pending = await this.pending(id);
    if (pending.recommended_by !== user.id) {
      throw new ForbiddenException(RECOMMENDATION_MESSAGES.notYours);
    }
    await this.settle(pending.id, 'withdrawn', null, null);
    await recordEvent(this.db, {
      applicationId: id,
      type: 'recommendation_withdrawn',
      actor: user,
    });
    return (await this.latestFor([id])).get(id)!;
  }

  /**
   * A manager approves: the applicant moves to Offer, which emails them the
   * offer, and the recruiter is told.
   */
  async approve(id: number, user: AuthUser): Promise<RecommendationView> {
    await this.application(id, user);
    const pending = await this.pending(id);
    // Moving to Offer marks the pending recommendation approved by this
    // manager (see ApplicationsService.updateStage), and emails the offer.
    await this.applications.updateStage(id, 'Offer', user);
    await recordEvent(this.db, {
      applicationId: id,
      type: 'recommendation_approved',
      actor: user,
    });
    const me = await this.staff(user.id);
    void this.notifications.recommendationDecided(id, pending.recommended_by, {
      managerName: me ? fullName(me) : 'A manager',
      isApproved: true,
      reason: null,
      next: null,
    });
    return (await this.latestFor([id])).get(id)!;
  }

  /**
   * A manager doesn't approve. The applicant stays at Interview (nothing is
   * sent) or moves to Rejected (which emails them). The recruiter is told.
   */
  async decline(
    id: number,
    reason: string | undefined,
    next: NotApprovedNext,
    user: AuthUser,
  ): Promise<RecommendationView> {
    await this.application(id, user);
    const pending = await this.pending(id);
    await this.settle(pending.id, 'not_approved', user.id, reason || null);
    await recordEvent(this.db, {
      applicationId: id,
      type: 'recommendation_not_approved',
      actor: user,
      detail: reason || null,
    });
    if (next === 'rejected') {
      await this.applications.updateStage(id, 'Rejected', user);
    }
    const me = await this.staff(user.id);
    void this.notifications.recommendationDecided(id, pending.recommended_by, {
      managerName: me ? fullName(me) : 'A manager',
      isApproved: false,
      reason: reason || null,
      next,
    });
    return (await this.latestFor([id])).get(id)!;
  }

  private async pending(id: number) {
    const row = await this.db.query.offerRecommendations.findFirst({
      where: and(
        eq(offerRecommendations.application_id, id),
        eq(offerRecommendations.status, 'pending'),
      ),
    });
    if (!row) throw new ConflictException(RECOMMENDATION_MESSAGES.nonePending);
    return row;
  }

  /** Only if it is still pending, so two managers can't both decide. */
  private async settle(
    recId: number,
    status: OfferRecommendationStatus,
    decidedBy: number | null,
    decisionNote: string | null,
  ): Promise<void> {
    const [done] = await this.db
      .update(offerRecommendations)
      .set({
        status,
        decided_by: decidedBy,
        decided_at: new Date(),
        decision_note: decisionNote,
      })
      .where(
        and(
          eq(offerRecommendations.id, recId),
          eq(offerRecommendations.status, 'pending'),
        ),
      )
      .returning({ id: offerRecommendations.id });
    if (!done) throw new ConflictException(RECOMMENDATION_MESSAGES.changed);
  }

  private async application(id: number, user: AuthUser) {
    const app = await this.db.query.applications.findFirst({
      where: eq(applications.id, id),
      columns: { id: true, job_posting_id: true, kanban_stage: true },
    });
    if (!app || !(await canSeePosting(this.db, user, app.job_posting_id))) {
      throw new NotFoundException('Application not found.');
    }
    return app;
  }

  private staff(id: number) {
    return this.db.query.users.findFirst({
      where: eq(users.id, id),
      columns: { first_name: true, last_name: true },
    });
  }
}

/** Postgres 23505: the one-pending-per-application index said no. */
function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown) => (e as { code?: unknown } | null)?.code;
  return [code(err), code((err as { cause?: unknown })?.cause)].includes(
    '23505',
  );
}
