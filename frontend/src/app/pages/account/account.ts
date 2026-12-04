import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { ROLE_LABELS, UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import {
  NEW_PASSWORD_HINT,
  NEW_PASSWORD_VALIDATORS,
} from '../../core/auth/password-rules';
import { notBlank } from '../../shared/validators';

const NAME_MAX_LENGTH = 100;

/** What each staff role can do, for the "Your access" card. */
export const ACCESS: Partial<Record<UserRole, string[]>> = {
  [UserRole.MANAGER]: [
    'See every job posting and every application.',
    'Create and edit postings, and assign recruiters to them.',
    'Approve offers, manage team accounts, and read the activity log.',
  ],
  [UserRole.RECRUITER]: [
    'See applications for the postings you are assigned to.',
    'Move applicants through the stages, schedule interviews, and review.',
    'Recommend offers for a manager to approve.',
  ],
};

/**
 * Your own account, for applicants (/careers/account) and staff (/account):
 * name, email, password. Applicants also see whether their email is
 * confirmed and where their data is explained; staff see what their role
 * can do.
 */
@Component({
  selector: 'app-account',
  imports: [DatePipe, ReactiveFormsModule, RouterLink],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class Account implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly paths = AppPath;
  protected readonly hint = NEW_PASSWORD_HINT;
  protected readonly user = this.auth.user;
  protected readonly isStaff = computed(() =>
    this.auth.hasRole(UserRole.MANAGER, UserRole.RECRUITER),
  );
  protected readonly isManager = computed(() =>
    this.auth.hasRole(UserRole.MANAGER),
  );
  protected readonly roleLabel = computed(() => {
    const role = this.user()?.role;
    return role ? ROLE_LABELS[role] : '';
  });
  protected readonly access = computed(
    () => ACCESS[this.user()?.role ?? UserRole.APPLICANT] ?? [],
  );

  protected readonly initials = computed(() => {
    const u = this.user();
    return u
      ? `${u.first_name[0] ?? ''}${u.last_name[0] ?? ''}`.toUpperCase()
      : '';
  });

  // Name
  protected readonly nameForm = this.fb.group({
    first_name: [
      '',
      [Validators.required, notBlank, Validators.maxLength(NAME_MAX_LENGTH)],
    ],
    last_name: [
      '',
      [Validators.required, notBlank, Validators.maxLength(NAME_MAX_LENGTH)],
    ],
  });
  protected readonly isSavingName = signal(false);
  protected readonly nameNote = signal<string | null>(null);
  protected readonly nameError = signal<string | null>(null);

  // Password
  protected readonly passwordForm = this.fb.group({
    current: ['', Validators.required],
    next: ['', NEW_PASSWORD_VALIDATORS],
  });
  protected readonly showPasswords = signal(false);
  protected readonly isSavingPassword = signal(false);
  protected readonly passwordNote = signal<string | null>(null);
  protected readonly passwordError = signal<string | null>(null);

  // Email confirmation
  protected readonly isResending = signal(false);
  protected readonly confirmNote = signal<string | null>(null);

  ngOnInit(): void {
    this.fillName();
    // Fresh details (e.g. confirmed in another tab), then refill the form.
    this.auth.refreshUser().subscribe(() => this.fillName());
  }

  private fillName(): void {
    const u = this.user();
    if (u && !this.nameForm.dirty) {
      this.nameForm.setValue({
        first_name: u.first_name,
        last_name: u.last_name,
      });
    }
  }

  protected nameInvalid(field: 'first_name' | 'last_name'): boolean {
    const c = this.nameForm.controls[field];
    return c.invalid && (c.touched || c.dirty);
  }

  protected passwordInvalid(field: 'current' | 'next'): boolean {
    const c = this.passwordForm.controls[field];
    return c.invalid && (c.touched || c.dirty);
  }

  protected resetName(): void {
    this.nameForm.markAsPristine();
    this.nameError.set(null);
    this.fillName();
  }

  protected saveName(): void {
    if (this.nameForm.invalid) {
      this.nameForm.markAllAsTouched();
      return;
    }
    const { first_name, last_name } = this.nameForm.getRawValue();
    this.isSavingName.set(true);
    this.nameNote.set(null);
    this.nameError.set(null);
    this.auth
      .updateProfile({
        first_name: first_name.trim(),
        last_name: last_name.trim(),
      })
      .pipe(finalize(() => this.isSavingName.set(false)))
      .subscribe({
        next: () => {
          this.nameForm.markAsPristine();
          this.fillName();
          this.nameNote.set('Name saved.');
        },
        error: (err: unknown) =>
          this.nameError.set(
            apiErrorMessage(err, 'Could not save your name. Try again.'),
          ),
      });
  }

  protected savePassword(): void {
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      return;
    }
    const { current, next } = this.passwordForm.getRawValue();
    this.isSavingPassword.set(true);
    this.passwordNote.set(null);
    this.passwordError.set(null);
    this.auth
      .changePassword(current, next)
      .pipe(finalize(() => this.isSavingPassword.set(false)))
      .subscribe({
        next: () => {
          this.passwordForm.reset();
          this.showPasswords.set(false);
          this.passwordNote.set(
            'Password changed. Other devices have been signed out.',
          );
        },
        error: (err: unknown) =>
          this.passwordError.set(
            apiErrorMessage(err, 'Could not change the password. Try again.'),
          ),
      });
  }

  protected resendConfirmation(): void {
    this.isResending.set(true);
    this.confirmNote.set(null);
    this.auth
      .resendConfirmation()
      .pipe(finalize(() => this.isResending.set(false)))
      .subscribe({
        next: (res) => this.confirmNote.set(res.message),
        error: (err: unknown) =>
          this.confirmNote.set(
            apiErrorMessage(err, 'Could not send the link. Try again.'),
          ),
      });
  }
}
