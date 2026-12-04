import { ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Database } from '../database/database.module.js';
import { ApplicationsService } from '../applications/applications.service.js';
import { BulkStageDto } from '../applications/dto/bulk-stage.dto.js';
import type { ApplicationEvent } from '../database/schema.js';
import {
  emailNote,
  noteEmail,
  recordEvent,
  withAppliedEntry,
} from './activity.js';

describe('activity log', () => {
  it('names the staff member and stores the move', async () => {
    const returning = vi.fn().mockResolvedValue([{ id: 42 }]);
    const values = vi.fn(() => ({ returning }));
    const db = {
      query: {
        users: {
          findFirst: vi
            .fn()
            .mockResolvedValue({ first_name: 'Maria', last_name: 'Santos' }),
        },
      },
      insert: vi.fn(() => ({ values })),
    } as unknown as Database;
    const id = await recordEvent(db, {
      applicationId: 11,
      type: 'stage_changed',
      actor: { id: 1 },
      fromStage: 'Interview',
      toStage: 'Rejected',
      detail: 'Reason: Position filled.',
    });
    expect(id).toBe(42);
    expect(values).toHaveBeenCalledWith({
      application_id: 11,
      type: 'stage_changed',
      actor_id: 1,
      actor_name: 'Maria Santos',
      from_stage: 'Interview',
      to_stage: 'Rejected',
      detail: 'Reason: Position filled.',
    });
  });

  it('never fails the action it records', async () => {
    const db = {
      insert: vi.fn(() => ({
        values: vi.fn().mockRejectedValue(new Error('db down')),
      })),
    } as unknown as Database;
    await expect(
      recordEvent(db, {
        applicationId: 11,
        type: 'applied',
        actor: null,
        actorName: 'Applicant',
      }),
    ).resolves.toBeNull();
  });
});

describe('email note on a logged event', () => {
  it('only says "emailed" when the email was sent', () => {
    expect(emailNote('sent')).toBe('Applicant emailed.');
    expect(emailNote('failed')).toBe('Email to applicant failed to send.');
    expect(emailNote('off')).toBeNull();
    expect(emailNote(null)).toBeNull();
  });

  const fakeDb = () => {
    const where = vi.fn().mockResolvedValue(undefined);
    const set = vi.fn(() => ({ where }));
    const db = { update: vi.fn(() => ({ set })) } as unknown as Database;
    return { db, set };
  };

  it('adds the note to the event once the send is done', async () => {
    const { db, set } = fakeDb();
    await noteEmail(db, 42, 'failed');
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('leaves the event alone when there is nothing to say', async () => {
    const { db, set } = fakeDb();
    await noteEmail(db, 42, 'off');
    await noteEmail(db, null, 'sent');
    expect(set).not.toHaveBeenCalled();
  });

  it('never throws when saving the note fails', async () => {
    const db = {
      update: vi.fn(() => {
        throw new Error('db down');
      }),
    } as unknown as Database;
    await expect(noteEmail(db, 42, 'sent')).resolves.toBeUndefined();
  });
});

describe('applied entry for older applications', () => {
  const app = { id: 7, submitted_at: new Date('2026-11-02T09:00:00Z') };

  it('adds one from the submit time when the log has none', () => {
    const [first] = withAppliedEntry([], app);
    expect(first).toMatchObject({
      type: 'applied',
      actor_name: 'Applicant',
      to_stage: 'Applied',
      created_at: app.submitted_at,
    });
  });

  it('keeps the log as it is when it already has one', () => {
    const events = [{ id: 3, type: 'applied' }] as ApplicationEvent[];
    expect(withAppliedEntry(events, app)).toBe(events);
  });
});

describe('bulk move', () => {
  const errorsFor = async (body: object) =>
    (await validate(plainToInstance(BulkStageDto, body))).map(
      (e) => e.property,
    );

  it('checks the picks and the stage', async () => {
    expect(await errorsFor({ ids: [1, 2], kanban_stage: 'Rejected' })).toEqual(
      [],
    );
    expect(await errorsFor({ ids: [], kanban_stage: 'Rejected' })).toEqual([
      'ids',
    ]);
    expect(await errorsFor({ ids: [1, 1], kanban_stage: 'Interview' })).toEqual(
      ['ids'],
    );
    // Offers and declines go one at a time, never in bulk.
    for (const stage of ['Offer', 'Declined']) {
      expect(await errorsFor({ ids: [1], kanban_stage: stage })).toEqual([
        'kanban_stage',
      ]);
    }
  });

  it('moves each one, and reports the ones that could not move', async () => {
    const service = Object.create(
      ApplicationsService.prototype,
    ) as ApplicationsService;
    service.updateStage = vi
      .fn()
      .mockResolvedValueOnce({ id: 1, kanban_stage: 'Rejected' })
      .mockRejectedValueOnce(
        new ConflictException('Only the applicant can decline an offer.'),
      )
      .mockRejectedValueOnce(new Error('boom'));
    const results = await service.bulkUpdateStage([1, 2, 3], 'Rejected', {
      id: 9,
      role: 'manager',
    } as never);
    expect(results).toEqual([
      { id: 1, ok: true, kanban_stage: 'Rejected' },
      { id: 2, ok: false, error: 'Only the applicant can decline an offer.' },
      { id: 3, ok: false, error: 'Something went wrong. Try again.' },
    ]);
  });
});
