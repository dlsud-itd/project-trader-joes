import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { EmailOutcome } from '../activity/activity.js';
import { DB, type Database } from '../database/database.module.js';
import { calendarFile } from '../interviews/interview-calendar.js';
import { formatInterviewTime } from '../interviews/interview-time.js';
import {
  applications,
  type Interview,
  jobAssignments,
  type KanbanStage,
  type OfferResponse,
  type UserRole,
  users,
} from '../database/schema.js';
import { isNotifiedStage } from './applicant-status.js';
import { EmailClient } from './email.client.js';
import {
  applicationReceivedEmail,
  contactTeamEmail,
  type EmailContent,
  interviewEmail,
  type InterviewEmailKind,
  type EmailDetails,
  offerRecommendedEmail,
  accountExistsEmail,
  emailConfirmationEmail,
  passwordResetEmail,
  offerResponseEmail,
  offerResponseStaffEmail,
  recommendationDecidedEmail,
  stageChangedEmail,
} from './email-templates.js';

/** The applicant to email, and what the email is about. */
type Recipient = EmailDetails & { email: string; postingId: number };

/**
 * Emails applicants about their application: once when it is submitted, and
 * when it moves to Interview, Offer, or Rejected.
 *
 * Callers don't wait: each method starts sending and returns at once, so a
 * slow or failing email never holds up or fails the request. Failures are
 * logged. The returned promise never rejects; it says how the send went,
 * so the activity log only says "emailed" when it was.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly email: EmailClient,
    private readonly config: ConfigService,
  ) {}

  /**
   * The careers site the emails link to: APP_URL, or else the first
   * CORS_ORIGINS entry (the frontend). No link when neither is set.
   */
  private appUrl(): string | undefined {
    const appUrl = this.config.get<string>('APP_URL')?.trim();
    if (appUrl) return appUrl;
    const origin = this.config.get<string>('CORS_ORIGINS')?.split(',')[0];
    return origin?.trim() || undefined;
  }

  applicationReceived(applicationId: number): Promise<EmailOutcome> {
    return this.deliver(
      applicationId,
      'application received',
      applicationReceivedEmail,
    );
  }

  /**
   * Does nothing (null) for stages the applicant isn't emailed about.
   */
  stageChanged(
    applicationId: number,
    stage: KanbanStage,
  ): Promise<EmailOutcome | null> {
    if (!isNotifiedStage(stage)) return Promise.resolve(null);
    return this.deliver(
      applicationId,
      `moved to ${stage}`,
      (details: EmailDetails) => stageChangedEmail(details, stage),
    );
  }

  /**
   * The applicant answered their offer: confirms it to them, and tells the
   * managers and the recruiters assigned to the posting.
   */
  async offerResponded(
    applicationId: number,
    response: OfferResponse,
    /** The team recorded an answer the applicant gave them in person. */
    byTeam = false,
  ): Promise<void> {
    await this.deliver(applicationId, `offer ${response}`, (details) =>
      offerResponseEmail(details, response, byTeam),
    );
    try {
      const recipient = await this.recipient(applicationId);
      if (!recipient) return;
      const team = await this.hiringTeam(recipient.postingId);
      if (!team.length) {
        this.logger.warn(
          `Application ${applicationId}: no hiring team to tell about the offer.`,
        );
        return;
      }
      // One at a time, so one bad address doesn't stop the rest.
      for (const member of team) {
        try {
          await this.email.send(
            member.email,
            offerResponseStaffEmail(
              {
                ...recipient,
                applicationId,
                staffName: member.first_name,
              },
              response,
            ),
          );
        } catch (err) {
          this.logger.error(
            `Application ${applicationId}: team email to user ${member.id} not sent (offer ${response}). ` +
              (err instanceof Error ? err.message : String(err)),
          );
        }
      }
    } catch (err) {
      this.logger.error(
        `Application ${applicationId}: team emails not sent (offer ${response}). ` +
          (err instanceof Error ? err.message : String(err)),
      );
    }
  }

  /**
   * Forwards an applicant's message to the hiring team, with replies going
   * to the applicant. Unlike the other emails, the caller waits: it resolves
   * with how many team members got it, and rejects when nobody did.
   */
  async contactTeam(
    applicationId: number,
    message: string,
    status: string,
  ): Promise<number> {
    const recipient = await this.recipient(applicationId);
    if (!recipient) throw new Error('Application has no applicant details.');
    const team = await this.hiringTeam(recipient.postingId);
    let sent = 0;
    for (const member of team) {
      try {
        const isSent = await this.email.send(
          member.email,
          contactTeamEmail({
            ...recipient,
            applicationId,
            staffName: member.first_name,
            applicantEmail: recipient.email,
            message,
            status,
          }),
          { replyTo: { name: recipient.fullName, email: recipient.email } },
        );
        if (isSent) sent++;
      } catch (err) {
        this.logger.error(
          `Application ${applicationId}: message to user ${member.id} not sent. ` +
            (err instanceof Error ? err.message : String(err)),
        );
      }
    }
    if (!sent) {
      throw new Error(
        team.length
          ? 'No team member could be emailed.'
          : 'No hiring team to email.',
      );
    }
    this.logger.log(
      `Application ${applicationId}: applicant message sent to ${sent} team member(s).`,
    );
    return sent;
  }

  /**
   * Emails the applicant about their interview, with an "Add to calendar"
   * file (a cancelling one when the interview is called off). Like the
   * other emails it never throws; failures are logged.
   */
  async interviewChanged(
    applicationId: number,
    interview: Interview,
    kind: InterviewEmailKind,
  ): Promise<EmailOutcome> {
    try {
      const recipient = await this.recipient(applicationId);
      if (!recipient) {
        this.logger.warn(`Application ${applicationId}: no applicant email.`);
        return 'off';
      }
      const when = formatInterviewTime(
        interview.scheduled_at,
        interview.duration_minutes,
      );
      const where =
        interview.mode === 'online'
          ? (interview.meeting_url ?? 'Online')
          : (interview.location ?? '');
      const ics = calendarFile({
        uid: `interview-${interview.id}@talentflow`,
        sequence: interview.sequence,
        start: interview.scheduled_at,
        minutes: interview.duration_minutes,
        title: `Interview: ${recipient.postingTitle}`,
        description: [
          `Interview for ${recipient.postingTitle}.`,
          interview.mode === 'online' && interview.meeting_url
            ? `Join: ${interview.meeting_url}`
            : '',
          interview.notes ?? '',
        ]
          .filter(Boolean)
          .join(String.fromCharCode(10)),
        location: where,
        url: interview.meeting_url,
        isCancelled: kind === 'cancelled',
      });
      const isSent = await this.email.send(
        recipient.email,
        interviewEmail(
          {
            ...recipient,
            when,
            mode: interview.mode,
            location: interview.location,
            meetingUrl: interview.meeting_url,
            notes: interview.notes,
          },
          kind,
        ),
        { attachments: [{ name: 'interview.ics', content: ics }] },
      );
      if (!isSent) return 'off';
      this.logger.log(
        `Application ${applicationId}: emailed (interview ${kind}).`,
      );
      return 'sent';
    } catch (err) {
      this.logger.error(
        `Application ${applicationId}: email not sent (interview ${kind}). ` +
          (err instanceof Error ? err.message : String(err)),
      );
      return 'failed';
    }
  }

  /** The "confirm your email" link for a new applicant account. */
  async emailConfirmation(
    to: { email: string; first_name: string },
    token: string,
    days: number,
  ): Promise<EmailOutcome> {
    try {
      const isSent = await this.email.send(
        to.email,
        emailConfirmationEmail({
          firstName: to.first_name,
          email: to.email,
          token,
          days,
          appUrl: this.appUrl(),
        }),
      );
      return isSent ? 'sent' : 'off';
    } catch (err) {
      this.logger.error(
        `Confirmation email not sent. ` +
          (err instanceof Error ? err.message : String(err)),
      );
      return 'failed';
    }
  }

  /** Tells an account's owner that someone tried to sign up with it. */
  async accountExists(to: {
    email: string;
    first_name: string;
  }): Promise<EmailOutcome> {
    try {
      const isSent = await this.email.send(
        to.email,
        accountExistsEmail({
          firstName: to.first_name,
          email: to.email,
          appUrl: this.appUrl(),
        }),
      );
      return isSent ? 'sent' : 'off';
    } catch (err) {
      this.logger.error(
        `Account-exists email not sent. ` +
          (err instanceof Error ? err.message : String(err)),
      );
      return 'failed';
    }
  }

  /**
   * Emails a password reset link. Unlike the applicant emails, the caller
   * waits, but it still never throws: the page says the same thing either
   * way, so it can't be used to find out which emails have accounts.
   */
  async passwordReset(
    to: { email: string; first_name: string; role?: UserRole },
    token: string,
    minutes: number,
  ): Promise<EmailOutcome> {
    try {
      const isSent = await this.email.send(
        to.email,
        passwordResetEmail({
          firstName: to.first_name,
          email: to.email,
          token,
          minutes,
          appUrl: this.appUrl(),
          isStaff: !!to.role && to.role !== 'applicant',
        }),
      );
      return isSent ? 'sent' : 'off';
    } catch (err) {
      this.logger.error(
        `Password reset email not sent. ` +
          (err instanceof Error ? err.message : String(err)),
      );
      return 'failed';
    }
  }

  /** Asks every active manager to review a recruiter's recommendation. */
  async offerRecommended(
    applicationId: number,
    recruiterName: string,
    note: string,
  ): Promise<void> {
    try {
      const recipient = await this.recipient(applicationId);
      if (!recipient) return;
      const managers = await this.db
        .select({
          id: users.id,
          email: users.email,
          first_name: users.first_name,
        })
        .from(users)
        .where(and(eq(users.role, 'manager'), eq(users.is_active, true)));
      for (const manager of managers) {
        try {
          await this.email.send(
            manager.email,
            offerRecommendedEmail({
              ...recipient,
              applicationId,
              staffName: manager.first_name,
              recruiterName,
              note,
            }),
          );
        } catch (err) {
          this.logger.error(
            `Application ${applicationId}: recommendation email to user ${manager.id} not sent. ` +
              (err instanceof Error ? err.message : String(err)),
          );
        }
      }
    } catch (err) {
      this.logger.error(
        `Application ${applicationId}: recommendation emails not sent. ` +
          (err instanceof Error ? err.message : String(err)),
      );
    }
  }

  /** Tells the recruiter whether their recommendation was approved. */
  async recommendationDecided(
    applicationId: number,
    recruiterId: number | null,
    decision: {
      managerName: string;
      isApproved: boolean;
      reason: string | null;
      next: 'interview' | 'rejected' | null;
    },
  ): Promise<void> {
    if (recruiterId === null) return;
    try {
      const [recipient, recruiter] = await Promise.all([
        this.recipient(applicationId),
        this.db.query.users.findFirst({
          where: and(eq(users.id, recruiterId), eq(users.is_active, true)),
          columns: { email: true, first_name: true },
        }),
      ]);
      if (!recipient || !recruiter) return;
      await this.email.send(
        recruiter.email,
        recommendationDecidedEmail({
          ...recipient,
          applicationId,
          staffName: recruiter.first_name,
          ...decision,
        }),
      );
    } catch (err) {
      this.logger.error(
        `Application ${applicationId}: decision email to the recruiter not sent. ` +
          (err instanceof Error ? err.message : String(err)),
      );
    }
  }

  /** Active managers, and active recruiters assigned to the posting. */
  private async hiringTeam(postingId: number) {
    const assigned = this.db
      .select({ id: jobAssignments.user_id })
      .from(jobAssignments)
      .where(eq(jobAssignments.job_posting_id, postingId));
    return this.db
      .select({
        id: users.id,
        email: users.email,
        first_name: users.first_name,
      })
      .from(users)
      .where(
        and(
          eq(users.is_active, true),
          or(
            eq(users.role, 'manager'),
            and(eq(users.role, 'recruiter'), inArray(users.id, assigned)),
          ),
        ),
      );
  }

  private async deliver(
    applicationId: number,
    reason: string,
    build: (details: EmailDetails) => EmailContent,
  ): Promise<EmailOutcome> {
    try {
      const recipient = await this.recipient(applicationId);
      if (!recipient) {
        this.logger.warn(`Application ${applicationId}: no applicant email.`);
        return 'off';
      }
      const isSent = await this.email.send(recipient.email, build(recipient));
      if (!isSent) return 'off';
      this.logger.log(`Application ${applicationId}: emailed (${reason}).`);
      return 'sent';
    } catch (err) {
      this.logger.error(
        `Application ${applicationId}: email not sent (${reason}). ` +
          (err instanceof Error ? err.message : String(err)),
      );
      return 'failed';
    }
  }

  private async recipient(applicationId: number): Promise<Recipient | null> {
    const row = await this.db.query.applications.findFirst({
      where: eq(applications.id, applicationId),
      columns: { id: true, job_posting_id: true },
      with: {
        posting: { columns: { title: true } },
        profile: { columns: { full_name: true, email: true } },
      },
    });
    if (!row?.profile) return null;
    return {
      postingId: row.job_posting_id,
      email: row.profile.email,
      fullName: row.profile.full_name,
      postingTitle: row.posting.title,
      appUrl: this.appUrl(),
    };
  }
}
