import type { Database } from '../database/database.module.js';
import {
  ActivityService,
  EXPORT_LIMIT,
  phDayStart,
} from './activity.service.js';

/** A database stand-in that returns `rows` and records the limit asked for. */
function fakeDb(rows: { id: number }[]) {
  const calls: { limit?: number } = {};
  const chain = {
    select: () => chain,
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: (n: number) => {
      calls.limit = n;
      return Promise.resolve(rows.slice(0, n));
    },
  };
  return { db: chain as unknown as Database, calls };
}

describe('ActivityService', () => {
  it('reads PH days from midnight Manila time', () => {
    expect(phDayStart('2026-12-03').toISOString()).toBe(
      '2026-12-02T16:00:00.000Z',
    );
  });

  it('gives a page and where the next one starts', async () => {
    const rows = [5, 4, 3].map((id) => ({ id }));
    const { db, calls } = fakeDb(rows);
    const page = await new ActivityService(db).list({ limit: 2 });
    expect(calls.limit).toBe(3);
    expect(page.events.map((e) => e.id)).toEqual([5, 4]);
    expect(page.next_before).toBe(4);
  });

  it('says when there are no more', async () => {
    const { db } = fakeDb([{ id: 2 }, { id: 1 }]);
    const page = await new ActivityService(db).list({});
    expect(page.events.length).toBe(2);
    expect(page.next_before).toBeNull();
  });

  it('exports up to the limit and says when rows were left out', async () => {
    const rows = Array.from({ length: EXPORT_LIMIT + 1 }, (_, i) => ({
      id: i + 1,
    }));
    const { db, calls } = fakeDb(rows);
    const out = await new ActivityService(db).exportRows({ before: 3 });
    expect(calls.limit).toBe(EXPORT_LIMIT + 1);
    expect(out.rows.length).toBe(EXPORT_LIMIT);
    expect(out.left_out).toBe(true);
  });
});
