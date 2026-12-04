import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, eq, gt, gte, inArray, lt, notExists } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module.js';
import {
  applicationEvents,
  applications,
  resumes,
} from '../database/schema.js';
import { ResumeStorage } from '../resumes/resume-storage.js';
import {
  ENDED_STAGES,
  FIRST_RUN_AFTER_MS,
  isRetentionOn,
  KEEP_MONTHS,
  monthsBefore,
  RUN_EVERY_MS,
} from './retention.js';

/** How many applications are looked at per round. */
export const BATCH_SIZE = 100;

export type ExpiredApplication = {
  id: number;
  /** The resume file in Appwrite, if there is one. */
  storage_file_id: string | null;
};

export type CleanUpResult = { deleted: number; kept: number };

/**
 * Deletes applications we said no to (Rejected or Declined) once nothing has
 * happened to them for KEEP_MONTHS, as the privacy notice promises. The
 * resume file goes first; if that fails the application is kept and tried
 * again the next day. Everything else about the application (profile,
 * resume row, AI score, notes, ratings, interviews, activity log) is removed
 * with it by the database's ON DELETE CASCADE. Applicant accounts are kept.
 *
 * Runs once a day while the API is up. Set DELETE_OLD_APPLICATIONS=false to
 * turn it off.
 */
@Injectable()
export class RetentionService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RetentionService.name);
  private timers: NodeJS.Timeout[] = [];
  private isRunning = false;

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly storage: ResumeStorage,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    if (!isRetentionOn(this.config.get<string>('DELETE_OLD_APPLICATIONS'))) {
      this.logger.log('Deleting old applications is turned off.');
      return;
    }
    const run = () => void this.runSafely();
    // unref() so the timers never keep the process (or a test) alive.
    this.timers.push(setTimeout(run, FIRST_RUN_AFTER_MS).unref());
    this.timers.push(setInterval(run, RUN_EVERY_MS).unref());
  }

  onApplicationShutdown(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  /** One clean-up, logged; never throws. Skipped if one is still going. */
  async runSafely(now = new Date()): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const { deleted, kept } = await this.deleteExpired(now);
      if (deleted || kept) {
        this.logger.log(
          `Deleted ${deleted} application(s) older than ${KEEP_MONTHS} months` +
            (kept
              ? `; kept ${kept} whose resume file could not be removed.`
              : '.'),
        );
      }
    } catch (err) {
      this.logger.error(`Deleting old applications failed: ${String(err)}`);
    } finally {
      this.isRunning = false;
    }
  }

  /** Deletes every expired application, a batch at a time. */
  async deleteExpired(now = new Date()): Promise<CleanUpResult> {
    const cutoff = monthsBefore(now, KEEP_MONTHS);
    const result: CleanUpResult = { deleted: 0, kept: 0 };
    let afterId = 0;
    for (;;) {
      const batch = await this.findExpired(cutoff, afterId, BATCH_SIZE);
      if (batch.length === 0) break;
      afterId = batch[batch.length - 1].id;

      const ready: number[] = [];
      for (const app of batch) {
        if (await this.removeFile(app)) ready.push(app.id);
        else result.kept++;
      }
      if (ready.length) result.deleted += await this.deleteRows(ready, cutoff);
      if (batch.length < BATCH_SIZE) break;
    }
    return result;
  }

  /**
   * Rejected or Declined, unchanged since the cutoff, and with nothing in
   * its activity log since then (e.g. a late message from the applicant).
   */
  protected expiredWhere(cutoff: Date) {
    return and(
      inArray(applications.kanban_stage, ENDED_STAGES),
      lt(applications.updated_at, cutoff),
      notExists(
        this.db
          .select({ id: applicationEvents.id })
          .from(applicationEvents)
          .where(
            and(
              eq(applicationEvents.application_id, applications.id),
              gte(applicationEvents.created_at, cutoff),
            ),
          ),
      ),
    );
  }

  protected async findExpired(
    cutoff: Date,
    afterId: number,
    limit: number,
  ): Promise<ExpiredApplication[]> {
    return this.db
      .select({ id: applications.id, storage_file_id: resumes.storage_file_id })
      .from(applications)
      .leftJoin(resumes, eq(resumes.application_id, applications.id))
      .where(and(this.expiredWhere(cutoff), gt(applications.id, afterId)))
      .orderBy(asc(applications.id))
      .limit(limit);
  }

  /** Deletes the rows, checking again in case one was moved meanwhile. */
  protected async deleteRows(ids: number[], cutoff: Date): Promise<number> {
    const gone = await this.db
      .delete(applications)
      .where(and(inArray(applications.id, ids), this.expiredWhere(cutoff)))
      .returning({ id: applications.id });
    return gone.length;
  }

  /** True when the application has no Appwrite file left. */
  private async removeFile(app: ExpiredApplication): Promise<boolean> {
    if (!app.storage_file_id) return true;
    try {
      await this.storage.remove(app.storage_file_id);
      return true;
    } catch {
      // ResumeStorage already logged why.
      return false;
    }
  }
}
