import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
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

export type PublicUser = Omit<User, 'password_hash' | 'token_version'>;

@Injectable()
export class UsersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accounts: AccountStatusService,
  ) {}

  /** Removes the password hash before a user leaves the API. */
  static toPublic({
    password_hash: _hash,
    token_version: _version,
    ...user
  }: User): PublicUser {
    return user;
  }

  /** Saves a new password (hashed). Old reset links stop working. */
  /**
   * Sets a new password and bumps the token version, so every sign-in made
   * before now stops working. Returns the new version. A reset link proves
   * the person reads that inbox, so `confirmEmail` also marks it confirmed.
   */
  async setPassword(
    id: number,
    password: string,
    { confirmEmail = false } = {},
  ): Promise<number> {
    const [row] = await this.db
      .update(users)
      .set({
        password_hash: await bcrypt.hash(password, SALT_ROUNDS),
        token_version: sql`${users.token_version} + 1`,
        ...(confirmEmail
          ? {
              email_verified_at: sql`coalesce(${users.email_verified_at}, now())`,
            }
          : {}),
      })
      .where(eq(users.id, id))
      .returning({ token_version: users.token_version });
    return row.token_version;
  }

  /** Marks the email confirmed, if it wasn't already. */
  async confirmEmail(id: number): Promise<void> {
    await this.db
      .update(users)
      .set({ email_verified_at: sql`now()` })
      .where(and(eq(users.id, id), isNull(users.email_verified_at)));
  }

  /** The full row, password hash included; for sign-in checks only. */
  findAuthById(id: number): Promise<User | undefined> {
    return this.db.query.users.findFirst({ where: eq(users.id, id) });
  }

  findByEmail(email: string): Promise<User | undefined> {
    return this.db.query.users.findFirst({
      where: eq(users.email, email.toLowerCase()),
    });
  }

  /** Changes a user's own name, from their Account page. */
  async updateName(
    id: number,
    name: { first_name: string; last_name: string },
  ): Promise<PublicUser> {
    const [row] = await this.db
      .update(users)
      .set({ ...name, updated_at: new Date() })
      .where(eq(users.id, id))
      .returning();
    if (!row) throw new NotFoundException('User not found.');
    return UsersService.toPublic(row);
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
        // Applicants confirm by email. A manager made staff accounts, so
        // those count as confirmed.
        email_verified_at: input.role === 'applicant' ? null : new Date(),
      })
      .returning();
    return UsersService.toPublic(created);
  }

  /**
   * Edits a staff account. Managers can't change their own role or turn
   * themselves off, and the last active manager stays a manager. Turning an
   * account off, or making a recruiter a manager, also removes it from its
   * postings (only recruiters are assigned; managers see every posting).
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
      })
      .where(eq(users.id, target.id))
      .returning();
    // Same as a password change: the old password's sign-ins all end, so a
    // manager can lock someone out of a stolen session by setting a new one.
    if (dto.password) await this.setPassword(target.id, dto.password);
    const leavesRecruiting = changesRole && target.role === 'recruiter';
    if (turnsOff || leavesRecruiting) {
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
