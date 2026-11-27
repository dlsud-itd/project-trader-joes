import { and, eq } from 'drizzle-orm';
import type { AuthUser } from '../common/types/auth-user.js';
import type { Database } from '../database/database.module.js';
import { jobAssignments } from '../database/schema.js';

/**
 * Who may see a posting's applicants: managers see every posting, recruiters
 * only the postings they are assigned to, and applicants none.
 */

/** The ids of the postings a recruiter is assigned to. */
export async function assignedPostingIds(
  db: Database,
  userId: number,
): Promise<number[]> {
  const rows = await db
    .select({ id: jobAssignments.job_posting_id })
    .from(jobAssignments)
    .where(eq(jobAssignments.user_id, userId));
  return rows.map((row) => row.id);
}

/**
 * The postings whose applicants this user may see: null means every posting
 * (managers), an empty list means none.
 */
export async function visiblePostingIds(
  db: Database,
  user: AuthUser,
): Promise<number[] | null> {
  if (user.role === 'manager') return null;
  if (user.role !== 'recruiter') return [];
  return assignedPostingIds(db, user.id);
}

/** Whether this user may see the applicants of one posting. */
export async function canSeePosting(
  db: Database,
  user: AuthUser,
  postingId: number,
): Promise<boolean> {
  if (user.role === 'manager') return true;
  if (user.role !== 'recruiter') return false;
  const assignment = await db.query.jobAssignments.findFirst({
    where: and(
      eq(jobAssignments.job_posting_id, postingId),
      eq(jobAssignments.user_id, user.id),
    ),
    columns: { id: true },
  });
  return assignment !== undefined;
}
