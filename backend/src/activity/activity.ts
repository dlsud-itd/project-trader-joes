import { Logger } from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.module.js';
import {
  type ApplicationEvent,
  applicationEvents,
  type ApplicationEventType,
  type KanbanStage,
  users,
} from '../database/schema.js';

const logger = new Logger('Activity');

/** Who did something: a staff member's id, or the applicant (null). */
export type Actor = { id: number } | null;

/** One thing to add to an application's activity log. */
export type NewEvent = {
  applicationId: number;
  type: ApplicationEventType;
  actor: Actor;
  /** For the applicant, their name; staff names are looked up. */
  actorName?: string;
  fromStage?: KanbanStage | null;
  toStage?: KanbanStage | null;
  detail?: string | null;
};

/**
 * How an email to the applicant went: sent, failed, or not sent because
 * email is turned off (or there was no one to send it to).
 */
export type EmailOutcome = 'sent' | 'failed' | 'off';

/** What the log says about the email, or null to say nothing. */
export function emailNote(outcome: EmailOutcome | null): string | null {
  if (outcome === 'sent') return 'Applicant emailed.';
  if (outcome === 'failed') return 'Email to applicant failed to send.';
  return null;
}

/**
 * Adds an event to the activity log and returns its id. Never throws: the
 * log must not undo or block the thing it records, so a failure is only
 * logged (and null returned).
 */
export async function recordEvent(
  db: Database,
  event: NewEvent,
): Promise<number | null> {
  try {
    let actorName = event.actorName ?? null;
    if (event.actor && !actorName) {
      const user = await db.query.users.findFirst({
        where: eq(users.id, event.actor.id),
        columns: { first_name: true, last_name: true },
      });
      actorName = user ? `${user.first_name} ${user.last_name}`.trim() : null;
    }
    const [row] = await db
      .insert(applicationEvents)
      .values({
        application_id: event.applicationId,
        type: event.type,
        actor_id: event.actor?.id ?? null,
        actor_name: actorName,
        from_stage: event.fromStage ?? null,
        to_stage: event.toStage ?? null,
        detail: event.detail ?? null,
      })
      .returning({ id: applicationEvents.id });
    return row?.id ?? null;
  } catch (err) {
    logger.error(
      `Application ${event.applicationId}: activity "${event.type}" not recorded. ` +
        (err instanceof Error ? err.message : String(err)),
    );
    return null;
  }
}

/**
 * Adds how the email went to a logged event, once the send has finished.
 * The event is logged first so the move never waits on the email.
 */
export async function noteEmail(
  db: Database,
  eventId: number | null,
  outcome: EmailOutcome | null,
): Promise<void> {
  const note = emailNote(outcome);
  if (eventId === null || !note) return;
  try {
    await db
      .update(applicationEvents)
      .set({
        detail: sql`concat_ws(' ', ${applicationEvents.detail}, ${note}::text)`,
      })
      .where(eq(applicationEvents.id, eventId));
  } catch (err) {
    logger.error(
      `Activity ${eventId}: email note not saved. ` +
        (err instanceof Error ? err.message : String(err)),
    );
  }
}

/** An application's activity, oldest first. */
export function listEvents(
  db: Database,
  applicationId: number,
): Promise<ApplicationEvent[]> {
  return db
    .select()
    .from(applicationEvents)
    .where(eq(applicationEvents.application_id, applicationId))
    .orderBy(asc(applicationEvents.created_at), asc(applicationEvents.id));
}

/**
 * Applications sent before the log existed have no "applied" entry. Adds
 * one from the submit time so the timeline never starts empty. Not saved.
 */
export function withAppliedEntry(
  events: ApplicationEvent[],
  app: { id: number; submitted_at: Date },
): ApplicationEvent[] {
  if (events.some((e) => e.type === 'applied')) return events;
  const applied: ApplicationEvent = {
    id: 0,
    application_id: app.id,
    type: 'applied',
    actor_id: null,
    actor_name: 'Applicant',
    from_stage: null,
    to_stage: 'Applied',
    detail: null,
    created_at: app.submitted_at,
  };
  return [applied, ...events];
}
