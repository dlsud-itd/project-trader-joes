import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { and, asc, count, eq, inArray, ne } from 'drizzle-orm';
import type { AuthUser } from '../common/types/auth-user.js';
import { DB, type Database } from '../database/database.module.js';
import {
  applicationNotes,
  applicationRatings,
  jobAssignments,
  jobPostings,
  STAFF_ROLES,
  type User,
  type UserRole,
  users,
} from '../database/schema.js';
import { AccountStatusService } from './account-status.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import { SALT_ROUNDS } from './users.constants.js';

const LAST_MANAGER_MESSAGE =
  'There must be at least one active recruitment manager.';

export type PublicUser = Omit<User, 'password_hash'>;

@Injectable()
export class UsersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accounts: AccountStatusService,
  ) {}

  /** Removes the password hash before a user leaves the API. */
  static toPublic({ password_hash: _hash, ...user }: User): PublicUser {
    return user;
  }

  findByEmail(email: string): Promise<User | undefined> {
    return this.db.query.users.findFirst({
      where: eq(users.email, email.toLowerCase()),
    });
  }

  async findById(id: number): Promise<PublicUser> {
    const user = await this.db.query.users.findFirst({
      where: eq(users.id, id),
    });
    if (!user) throw new NotFoundException('User not found.');
    return UsersService.toPublic(user);
  }

  /**
   * Every staff account (managers and recruiters), sorted by last name,
   * without password hashes.
   */
  async findAll(): Promise<PublicUser[]> {
    const rows = await this.db.query.users.findMany({
      where: inArray(users.role, STAFF_ROLES),
      orderBy: [asc(users.last_name)],
    });
    return rows.map((row: User) => UsersService.toPublic(row));
  }

  async create(input: {
    email: string;
    password: string;
    first_name: string;
    last_name: string;
    role: UserRole;
  }): Promise<PublicUser> {
    const email = input.email.toLowerCase();
    if (await this.findByEmail(email)) {
      throw new ConflictException('Email is already registered.');
    }

    const [created] = await this.db
      .insert(users)
      .values({
        email,
        password_hash: await bcrypt.hash(input.password, SALT_ROUNDS),
        first_name: input.first_name.trim(),
        last_name: input.last_name.trim(),
        role: input.role,
      })
      .returning();
    return UsersService.toPublic(created);
  }

  /**
   * Edits a staff account. Managers can't change their own role or turn
   * themselves off, and the last active manager stays a manager. Turning an
   * account off also removes it from its postings.
   */
  async update(
    id: number,
    dto: UpdateUserDto,
    actor: AuthUser,
  ): Promise<PublicUser> {
    const target = await this.findStaff(id);
    const isSelf = target.id === actor.id;
    const changesRole = dto.role !== undefined && dto.role !== target.role;
    const turnsOff = dto.is_active === false && target.is_active;
    if (isSelf && (changesRole || dto.is_active === false)) {
      throw new BadRequestException(
        "You can't change your own role or turn off your own account.",
      );
    }
    if (
      target.role === 'manager' &&
      target.is_active &&
      (changesRole || turnsOff)
    ) {
      await this.assertAnotherActiveManager(target.id);
    }

    const email = dto.email?.toLowerCase();
    if (email && email !== target.email) {
      const taken = await this.findByEmail(email);
      if (taken && taken.id !== target.id) {
        throw new ConflictException('Email is already registered.');
      }
    }

    const [updated] = await this.db
      .update(users)
      .set({
        email,
        first_name: dto.first_name,
        last_name: dto.last_name,
        role: dto.role,
        is_active: dto.is_active,
        password_hash: dto.password
          ? await bcrypt.hash(dto.password, SALT_ROUNDS)
          : undefined,
      })
      .where(eq(users.id, target.id))
      .returning();
    if (turnsOff) {
      await this.db
        .delete(jobAssignments)
        .where(eq(jobAssignments.user_id, target.id));
    }
    this.accounts.forget(target.id);
    return UsersService.toPublic(updated);
  }

  /**
   * Deletes an account nobody would miss: no postings, notes, or ratings.
   * Deleting would wipe a recruiter's notes and ratings, so accounts with
   * activity are turned off instead.
   */
  async remove(id: number, actor: AuthUser): Promise<void> {
    const target = await this.findStaff(id);
    if (target.id === actor.id) {
      throw new BadRequestException("You can't delete your own account.");
    }
    if (target.role === 'manager' && target.is_active) {
      await this.assertAnotherActiveManager(target.id);
    }
    if (await this.hasActivity(target.id)) {
      throw new ConflictException(
        'This account has postings, notes, or ratings, so it can’t be ' +
          'deleted. Turn it off instead.',
      );
    }
    await this.db.delete(users).where(eq(users.id, target.id));
    this.accounts.forget(target.id);
  }

  /** Managers and recruiters only; applicant accounts aren't managed here. */
  private async findStaff(id: number): Promise<User> {
    const user = await this.db.query.users.findFirst({
      where: and(eq(users.id, id), inArray(users.role, STAFF_ROLES)),
    });
    if (!user) throw new NotFoundException('User not found.');
    return user;
  }

  private async assertAnotherActiveManager(exceptId: number): Promise<void> {
    const [row] = await this.db
      .select({ count: count() })
      .from(users)
      .where(
        and(
          eq(users.role, 'manager'),
          eq(users.is_active, true),
          ne(users.id, exceptId),
        ),
      );
    if (!row?.count) throw new BadRequestException(LAST_MANAGER_MESSAGE);
  }

  private async hasActivity(userId: number): Promise<boolean> {
    const counts = await Promise.all([
      this.db
        .select({ count: count() })
        .from(jobPostings)
        .where(eq(jobPostings.created_by, userId)),
      this.db
        .select({ count: count() })
        .from(applicationNotes)
        .where(eq(applicationNotes.author_id, userId)),
      this.db
        .select({ count: count() })
        .from(applicationRatings)
        .where(eq(applicationRatings.user_id, userId)),
    ]);
    return counts.some(([row]) => (row?.count ?? 0) > 0);
  }
}
