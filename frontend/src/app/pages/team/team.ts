import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { finalize, map, Observable } from 'rxjs';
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
import { UserChanges, UsersService } from '../../core/users';
import { Pager, pageOf } from '../../shared/pager';
import { notBlank } from '../../shared/validators';

type RoleOption = {
  value: StaffRole;
  label: string;
};

/** What the confirm dialog is asking about. */
type PendingAction = { user: User; kind: 'turn-off' | 'delete' };

/** Limits that match the API's register validation. */
const NAME_MAX_LENGTH = 100;
const PASSWORD_MIN_LENGTH = 8;
/** At least one letter and one number. */
const PASSWORD_PATTERN = /(?=.*[A-Za-z])(?=.*\d)/;

/** A new password is optional when editing, so `required` is added per mode. */
const PASSWORD_RULES: ValidatorFn[] = [
  Validators.minLength(PASSWORD_MIN_LENGTH),
  Validators.pattern(PASSWORD_PATTERN),
];

const LOAD_FAILED_MESSAGE = 'Could not load accounts.';
/** Rows per page in the accounts table. */
const ACCOUNTS_PAGE_SIZE = 20;
const SAVE_FAILED_MESSAGE = 'Could not save the account.';
const ACTION_FAILED_MESSAGE = 'Could not update the account.';

/** How long a toast stays. */
const TOAST_MS = 5000;

const fullName = (user: User) => `${user.first_name} ${user.last_name}`;

/**
 * Manager-only page for staff accounts (GET /api/users): create
 * (POST /api/auth/register), edit, turn off or on (PATCH /api/users/:id),
 * and delete accounts with no activity (DELETE /api/users/:id).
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
  /** Success toast. */
  protected readonly flash = signal<string | null>(null);
  /** Error toast for row actions (turn off, delete). */
  protected readonly actionError = signal<string | null>(null);
  /** The account just created or edited, highlighted in the list. */
  protected readonly newId = signal<number | null>(null);
  /** The account open in the form; null when creating a new one. */
  protected readonly editing = signal<User | null>(null);
  protected readonly pending = signal<PendingAction | null>(null);
  private readonly formDialog =
    viewChild<ElementRef<HTMLDialogElement>>('formDialog');
  private readonly confirmDialog =
    viewChild<ElementRef<HTMLDialogElement>>('confirmDialog');

  protected readonly users = signal<User[]>([]);
  protected readonly pageSize = ACCOUNTS_PAGE_SIZE;
  protected readonly page = signal(1);
  protected readonly pageUsers = computed(() =>
    pageOf(this.users(), this.page(), ACCOUNTS_PAGE_SIZE),
  );
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  /** The signed-in manager can't turn off, delete, or demote themselves. */
  protected readonly isEditingSelf = computed(
    () => this.editing()?.id === this.auth.user()?.id,
  );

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
    password: ['', { validators: [Validators.required, ...PASSWORD_RULES] }],
    role: [
      UserRole.RECRUITER as StaffRole,
      { validators: [Validators.required] },
    ],
  });

  constructor() {
    effect((onCleanup) => {
      if (!this.flash()) return;
      const timer = setTimeout(() => this.flash.set(null), TOAST_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  ngOnInit(): void {
    this.load();
  }

  protected isSelf(user: User): boolean {
    return user.id === this.auth.user()?.id;
  }

  protected isActive(user: User): boolean {
    return user.is_active !== false;
  }

  /** The form lives in a dialog so the page leads with the account list. */
  openNew(): void {
    this.editing.set(null);
    this.form.reset({ role: UserRole.RECRUITER });
    this.setPasswordRequired(true);
    this.form.controls.role.enable();
    this.openForm();
  }

  openEdit(user: User): void {
    this.editing.set(user);
    this.form.reset({
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
      password: '',
      role: user.role as StaffRole,
    });
    this.setPasswordRequired(false);
    if (this.isSelf(user)) this.form.controls.role.disable();
    else this.form.controls.role.enable();
    this.openForm();
  }

  closeForm(): void {
    this.formDialog()?.nativeElement.close();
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
    const editing = this.editing();
    const request: Observable<User> = editing
      ? this.usersService.update(editing.id, this.changesFor(editing))
      : this.createAccount();
    this.isSaving.set(true);
    this.errorMessage.set(null);
    request.pipe(finalize(() => this.isSaving.set(false))).subscribe({
      next: (user: User) => {
        this.putInList(user);
        this.closeForm();
        this.flash.set(
          editing
            ? `Changes saved for ${fullName(user)}.`
            : `Account created for ${fullName(user)}.`,
        );
      },
      error: (err: unknown) =>
        this.errorMessage.set(apiErrorMessage(err, SAVE_FAILED_MESSAGE)),
    });
  }

  /** Turning off asks first; turning back on is immediate. */
  toggleActive(user: User): void {
    if (this.isActive(user)) this.confirm({ user, kind: 'turn-off' });
    else this.applyAction(user, { is_active: true }, 'is on again');
  }

  askDelete(user: User): void {
    this.confirm({ user, kind: 'delete' });
  }

  cancelConfirm(): void {
    this.confirmDialog()?.nativeElement.close();
    this.pending.set(null);
  }

  confirmAction(): void {
    const action = this.pending();
    this.cancelConfirm();
    if (!action) return;
    if (action.kind === 'turn-off') {
      this.applyAction(action.user, { is_active: false }, 'is turned off');
      return;
    }
    this.actionError.set(null);
    this.usersService.remove(action.user.id).subscribe({
      next: () => {
        this.users.update((list: User[]) =>
          list.filter((u: User) => u.id !== action.user.id),
        );
        this.flash.set(`${fullName(action.user)} was deleted.`);
      },
      error: (err: unknown) =>
        this.actionError.set(apiErrorMessage(err, ACTION_FAILED_MESSAGE)),
    });
  }

  private applyAction(user: User, changes: UserChanges, done: string): void {
    this.actionError.set(null);
    this.usersService.update(user.id, changes).subscribe({
      next: (saved: User) => {
        this.putInList(saved);
        this.flash.set(`${fullName(saved)} ${done}.`);
      },
      error: (err: unknown) =>
        this.actionError.set(apiErrorMessage(err, ACTION_FAILED_MESSAGE)),
    });
  }

  private confirm(action: PendingAction): void {
    this.pending.set(action);
    this.confirmDialog()?.nativeElement.showModal();
  }

  private openForm(): void {
    this.errorMessage.set(null);
    this.formDialog()?.nativeElement.showModal();
  }

  private setPasswordRequired(required: boolean): void {
    const password = this.form.controls.password;
    password.setValidators(
      required ? [Validators.required, ...PASSWORD_RULES] : PASSWORD_RULES,
    );
    password.updateValueAndValidity();
  }

  private createAccount(): Observable<User> {
    const { first_name, last_name, ...account } = this.form.getRawValue();
    return this.auth
      .register({
        ...account,
        first_name: first_name.trim(),
        last_name: last_name.trim(),
      })
      .pipe(map(({ user }: RegisterResponse) => user));
  }

  /** Only the fields that changed; a blank password keeps the old one. */
  private changesFor(user: User): UserChanges {
    const raw = this.form.getRawValue();
    const changes: UserChanges = {};
    const first = raw.first_name.trim();
    const last = raw.last_name.trim();
    if (first !== user.first_name) changes.first_name = first;
    if (last !== user.last_name) changes.last_name = last;
    if (raw.email !== user.email) changes.email = raw.email;
    if (!this.isSelf(user) && raw.role !== user.role) changes.role = raw.role;
    if (raw.password) changes.password = raw.password;
    return changes;
  }

  /** Adds or replaces the account, keeps last-name order, and shows its page. */
  private putInList(user: User): void {
    this.users.update((list: User[]) =>
      [...list.filter((u: User) => u.id !== user.id), user].sort(
        (a: User, b: User) => a.last_name.localeCompare(b.last_name),
      ),
    );
    const index = this.users().findIndex((u: User) => u.id === user.id);
    this.page.set(Math.floor(index / ACCOUNTS_PAGE_SIZE) + 1);
    this.newId.set(user.id);
  }
}
