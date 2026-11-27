import type { AuthUser } from '../common/types/auth-user.js';
import {
  assignedPostingIds,
  canSeePosting,
  visiblePostingIds,
} from './posting-access.js';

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

/** The recruiter (user 2) is assigned to postings 4 and 9 only. */
const ASSIGNED = [4, 9];

function fakeDb() {
  const where = vi.fn(() => Promise.resolve(ASSIGNED.map((id) => ({ id }))));
  const findFirst = vi.fn(({ where: _w }: { where: unknown }) =>
    Promise.resolve(undefined),
  );
  return {
    db: {
      select: () => ({ from: () => ({ where }) }),
      query: { jobAssignments: { findFirst } },
    },
    where,
    findFirst,
  };
}

describe('posting access', () => {
  it('lists the postings a recruiter is assigned to', async () => {
    const { db } = fakeDb();
    await expect(
      assignedPostingIds(db as never, recruiter.id),
    ).resolves.toEqual(ASSIGNED);
  });

  it('gives managers every posting without a lookup', async () => {
    const { db, where, findFirst } = fakeDb();
    await expect(visiblePostingIds(db as never, manager)).resolves.toBeNull();
    await expect(canSeePosting(db as never, manager, 123)).resolves.toBe(true);
    expect(where).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('limits recruiters to their assigned postings', async () => {
    const { db, findFirst } = fakeDb();
    await expect(visiblePostingIds(db as never, recruiter)).resolves.toEqual(
      ASSIGNED,
    );

    findFirst.mockResolvedValueOnce({ id: 1 } as never);
    await expect(canSeePosting(db as never, recruiter, 4)).resolves.toBe(true);
    await expect(canSeePosting(db as never, recruiter, 5)).resolves.toBe(false);
  });

  it('gives applicants no posting at all', async () => {
    const { db, where, findFirst } = fakeDb();
    await expect(visiblePostingIds(db as never, applicant)).resolves.toEqual(
      [],
    );
    await expect(canSeePosting(db as never, applicant, 4)).resolves.toBe(false);
    expect(where).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
  });
});
