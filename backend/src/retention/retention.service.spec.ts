import type { ConfigService } from '@nestjs/config';
import type { Database } from '../database/database.module.js';
import type { ResumeStorage } from '../resumes/resume-storage.js';
import {
  BATCH_SIZE,
  type ExpiredApplication,
  RetentionService,
} from './retention.service.js';

/** The service with its two database calls replaced by an in-memory list. */
class TestRetention extends RetentionService {
  deletedIds: number[] = [];
  cutoffs: Date[] = [];

  constructor(
    private readonly expired: ExpiredApplication[],
    storage: Partial<ResumeStorage>,
    flag?: string,
  ) {
    super(
      {} as Database,
      storage as ResumeStorage,
      { get: () => flag } as unknown as ConfigService,
    );
  }

  protected override findExpired(cutoff: Date, afterId: number, limit: number) {
    this.cutoffs.push(cutoff);
    return Promise.resolve(
      this.expired.filter((a) => a.id > afterId).slice(0, limit),
    );
  }

  protected override deleteRows(ids: number[]) {
    this.deletedIds.push(...ids);
    return Promise.resolve(ids.length);
  }
}

const app = (id: number, file: string | null = null): ExpiredApplication => ({
  id,
  storage_file_id: file,
});

describe('RetentionService', () => {
  it('uses a cutoff 12 months back', async () => {
    const service = new TestRetention([], {});
    await service.deleteExpired(new Date('2027-12-04T00:00:00Z'));
    expect(service.cutoffs[0].toISOString()).toBe('2026-12-04T00:00:00.000Z');
  });

  it('removes the resume file, then the application', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const service = new TestRetention([app(1, 'file-1'), app(2)], { remove });
    expect(await service.deleteExpired()).toEqual({ deleted: 2, kept: 0 });
    expect(remove).toHaveBeenCalledWith('file-1');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(service.deletedIds).toEqual([1, 2]);
  });

  it('keeps an application whose file could not be removed', async () => {
    const remove = vi.fn().mockRejectedValue(new Error('down'));
    const service = new TestRetention([app(1, 'file-1'), app(2)], { remove });
    expect(await service.deleteExpired()).toEqual({ deleted: 1, kept: 1 });
    expect(service.deletedIds).toEqual([2]);
  });

  it('works through more than one batch', async () => {
    const many = Array.from({ length: BATCH_SIZE + 5 }, (_, i) => app(i + 1));
    const service = new TestRetention(many, {});
    expect((await service.deleteExpired()).deleted).toBe(BATCH_SIZE + 5);
  });

  it('never throws from the daily run', async () => {
    const service = new TestRetention([], {});
    vi.spyOn(service, 'deleteExpired').mockRejectedValue(new Error('db down'));
    await expect(service.runSafely()).resolves.toBeUndefined();
  });

  it('does not schedule anything when turned off', () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    new TestRetention([], {}, 'false').onApplicationBootstrap();
    expect(timeout).not.toHaveBeenCalled();
    timeout.mockRestore();
  });

  it('schedules a daily run when on, and stops on shutdown', () => {
    vi.useFakeTimers();
    try {
      const service = new TestRetention([], {});
      const run = vi.spyOn(service, 'runSafely').mockResolvedValue();
      service.onApplicationBootstrap();
      vi.advanceTimersByTime(5 * 60 * 1000);
      expect(run).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
      expect(run).toHaveBeenCalledTimes(2);
      service.onApplicationShutdown();
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
