import { and, eq, inArray, max, sql } from 'drizzle-orm';
import { splitRequirements } from '../ai-screenings/screening-prompt.js';
import type { Database } from '../database/database.module.js';
import {
  type AiScreening,
  applicationEvents,
  applications,
} from '../database/schema.js';

/** After this many days in one open stage, an applicant counts as waiting. */
export const STUCK_DAYS = 7;

/**
 * True when a finished score was made against a different requirements list
 * than the posting has now (a manager edited them), so it may be wrong.
 */
export function isScoreOutdated(
  screening: Pick<AiScreening, 'status' | 'requirement_matches'> | null,
  requirements: string,
): boolean {
  if (screening?.status !== 'completed' || !screening.requirement_matches) {
    return false;
  }
  const now = splitRequirements(requirements);
  const scored = screening.requirement_matches.map((m) => m.requirement);
  return (
    now.length !== scored.length || now.some((req, i) => req !== scored[i])
  );
}

/**
 * When each application last moved into the stage it's in now, from the
 * activity log. Missing for applications that never moved (or moved before
 * the log existed); use the submit time for those.
 */
export async function stageSinceMap(
  db: Database,
  ids?: readonly number[],
): Promise<Map<number, Date>> {
  if (ids?.length === 0) return new Map();
  const rows = await db
    .select({
      id: applicationEvents.application_id,
      since: max(applicationEvents.created_at),
    })
    .from(applicationEvents)
    .innerJoin(
      applications,
      eq(applications.id, applicationEvents.application_id),
    )
    .where(
      and(
        sql`${applicationEvents.to_stage}::text = ${applications.kanban_stage}::text`,
        ids ? inArray(applicationEvents.application_id, [...ids]) : undefined,
      ),
    )
    .groupBy(applicationEvents.application_id);
  return new Map(
    rows.flatMap((r) => (r.since ? [[r.id, r.since] as [number, Date]] : [])),
  );
}
