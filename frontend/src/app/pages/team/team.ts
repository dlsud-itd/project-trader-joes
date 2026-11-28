import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import {
  RegisterResponse,
  ROLE_LABELS,
  STAFF_ROLES,
  StaffRole,
  User,
  UserRole,
} from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { UsersService } from '../../core/users';
import { Pager, pageOf } from '../../shared/pager';
import { notBlank } from '../../shared/validators';

type RoleOption = {
  value: StaffRole;
  label: string;
};

/** Limits that match the API's register validation. */
const NAME_MAX_LENGTH = 100;
const PASSWORD_MIN_LENGTH = 8;
/** At least one letter and one number. */
const PASSWORD_PATTERN = /(?=.*[A-Za-z])(?=.*\d)/;

const LOAD_FAILED_MESSAGE = 'Could not load accounts.';
/** Rows per page in the accounts table. */
const ACCOUNTS_PAGE_SIZE = 20;
const CREATE_FAILED_MESSAGE = 'Could not create the account.';

/**
 * Manager-only page for staff accounts: lists every account
 * (GET /api/users) and creates new ones (POST /api/auth/register).
 */
@Component({
  selector: 'app-team',
  imports: [DatePipe, Pager, ReactiveFormsModule],
  templateUrl: './team.html',
  styleUrl: './team.scss',
})
export class Team implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly usersService = inject(UsersService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Only managers and recruiters are created here; applicants sign up on the
   * careers site.
   */
  protected readonly roles: RoleOption[] = STAFF_ROLES.map(
    (role: StaffRole) => ({ value: role, label: ROLE_LABELS[role] }),
  );
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly isSaving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly created = signal<User[]>([]);

  protected readonly users = signal<User[]>([]);
  protected readonly pageSize = ACCOUNTS_PAGE_SIZE;
  protected readonly page = signal(1);
  protected readonly pageUsers = computed(() =>
    pageOf(this.users(), this.page(), ACCOUNTS_PAGE_SIZE),
  );
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    first_name: [
      '',
      {
        validators: [
          Validators.required,
          notBlank,
          Validators.maxLength(NAME_MAX_LENGTH),
        ],
      },
    ],
    last_name: [
      '',
      {
        validators: [
          Validators.required,
          notBlank,
          Validators.maxLength(NAME_MAX_LENGTH),
        ],
      },
    ],
    email: ['', { validators: [Validators.required, Validators.email] }],
    password: [
      '',
      {
        validators: [
          Validators.required,
          Validators.minLength(PASSWORD_MIN_LENGTH),
          Validators.pattern(PASSWORD_PATTERN),
        ],
      },
    ],
    role: [
      UserRole.RECRUITER as StaffRole,
      { validators: [Validators.required] },
    ],
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.usersService
      .list()
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list: User[]) => this.users.set(list),
        error: (err: unknown) =>
          this.loadError.set(apiErrorMessage(err, LOAD_FAILED_MESSAGE)),
      });
  }

  shouldShowError(field: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || control.dirty);
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.isSaving.set(true);
    this.errorMessage.set(null);
    const { first_name, last_name, ...account } = this.form.getRawValue();
    this.auth
      .register({
        ...account,
        first_name: first_name.trim(),
        last_name: last_name.trim(),
      })
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: ({ user }: RegisterResponse) => {
          this.created.update((list: User[]) => [user, ...list]);
          this.users.update((list: User[]) =>
            [...list, user].sort((a: User, b: User) =>
              a.last_name.localeCompare(b.last_name),
            ),
          );
          this.form.reset({ role: this.form.controls.role.value });
        },
        error: (err: unknown) =>
          this.errorMessage.set(apiErrorMessage(err, CREATE_FAILED_MESSAGE)),
      });
  }
}
