import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthUser } from '../common/types/auth-user.js';
import { MAX_SCREENING_QUEUE_SIZE } from './ai-screenings.constants.js';
import { AiScreeningsService } from './ai-screenings.service.js';
import type { ScreeningQueue } from './screening-queue.js';

const manager: AuthUser = { id: 1, email: 'm@example.com', role: 'manager' };
const recruiter: AuthUser = {
  id: 2,
  email: 'r@example.com',
  role: 'recruiter',
};
const applicant: AuthUser = {
  id: 3,
  email: 'a@example.com',
  role: 'applicant',
};

/** A stand-in for ScreeningQueue with a fixed `size` and a spy on `run`. */
function fakeQueue(size: number) {
  return { size, run: vi.fn(() => Promise.resolve(undefined)) };
}

/**
 * A stand-in for the database: application 1 belongs to posting 7, and the
 * recruiter is assigned to it only when `assigned` is true.
 */
function fakeDb({ assigned = false, exists = true } = {}) {
  return {
    query: {
      applications: {
        findFirst: vi.fn(() =>
          Promise.resolve(exists ? { job_posting_id: 7 } : undefined),
        ),
      },
      jobAssignments: {
        findFirst: vi.fn(() =>
          Promise.resolve(assigned ? { id: 1 } : undefined),
        ),
      },
      aiScreenings: {
        findFirst: vi.fn(() => Promise.resolve({ application_id: 1 })),
      },
    },
  };
}

function makeService(queueSize: number, db = fakeDb()) {
  const queue = fakeQueue(queueSize);
  const service = new AiScreeningsService(
    db as never,
    {} as never,
    {} as never,
    queue as unknown as ScreeningQueue,
    {} as never,
    {} as never,
  );
  return { service, queue };
}

describe('AiScreeningsService.screen (queue cap)', () => {
  it('refuses new work once the queue is full, without touching the queue', async () => {
    const { service, queue } = makeService(MAX_SCREENING_QUEUE_SIZE);

    await expect(service.screen(1, false, manager)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(queue.run).not.toHaveBeenCalled();
  });

  it('still accepts work one below the cap', async () => {
    const { service, queue } = makeService(MAX_SCREENING_QUEUE_SIZE - 1);

    await expect(service.screen(1, false, manager)).resolves.toBeUndefined();
    expect(queue.run).toHaveBeenCalledTimes(1);
  });
});

describe('AiScreeningsService (who may screen and read)', () => {
  it('lets a recruiter screen an applicant of an assigned posting', async () => {
    const { service, queue } = makeService(0, fakeDb({ assigned: true }));

    await service.screen(1, false, recruiter);
    expect(queue.run).toHaveBeenCalledTimes(1);
  });

  it('hides applicants of other postings from recruiters (404)', async () => {
    const { service, queue } = makeService(0, fakeDb({ assigned: false }));

    await expect(service.screen(1, false, recruiter)).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.findOne(1, recruiter)).rejects.toThrow(
      NotFoundException,
    );
    expect(queue.run).not.toHaveBeenCalled();
  });

  it('never lets an applicant screen or read a fit score', async () => {
    const { service, queue } = makeService(0, fakeDb({ assigned: true }));

    await expect(service.screen(1, false, applicant)).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.findOne(1, applicant)).rejects.toThrow(
      NotFoundException,
    );
    expect(queue.run).not.toHaveBeenCalled();
  });

  it('returns 404 for an application that does not exist', async () => {
    const { service } = makeService(0, fakeDb({ exists: false }));

    await expect(service.findOne(1, manager)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('gives managers the saved screening for any posting', async () => {
    const { service } = makeService(0);

    await expect(service.findOne(1, manager)).resolves.toEqual({
      application_id: 1,
    });
  });
});

describe('AiScreeningsService (after upload)', () => {
  function withEvents(flag: string | undefined, queueSize = 0) {
    const queue = fakeQueue(queueSize);
    const onUploaded = vi.fn();
    const service = new AiScreeningsService(
      fakeDb() as never,
      {} as never,
      {} as never,
      queue as unknown as ScreeningQueue,
      { onUploaded } as never,
      { get: () => flag } as never,
    );
    return { service, queue, onUploaded };
  }

  it('listens for uploads unless turned off', () => {
    const on = withEvents(undefined);
    on.service.onModuleInit();
    expect(on.onUploaded).toHaveBeenCalledTimes(1);

    const off = withEvents('false');
    off.service.onModuleInit();
    expect(off.onUploaded).not.toHaveBeenCalled();
  });

  it('queues the screening, and skips it when the queue is full', async () => {
    const free = withEvents(undefined);
    await free.service.autoScreen(1);
    expect(free.queue.run).toHaveBeenCalledTimes(1);

    const full = withEvents(undefined, MAX_SCREENING_QUEUE_SIZE);
    await full.service.autoScreen(1);
    expect(full.queue.run).not.toHaveBeenCalled();
  });

  it('never throws when the screening fails', async () => {
    const { service, queue } = withEvents(undefined);
    queue.run.mockReturnValueOnce(Promise.reject(new Error('Gemini down')));
    await expect(service.autoScreen(1)).resolves.toBeUndefined();
  });
});
