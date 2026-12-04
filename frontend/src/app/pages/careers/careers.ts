import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  linkedSignal,
  OnInit,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { autoRefresh } from '../../core/auto-refresh';
import { ApplicationsService, MyApplication } from '../../core/applications';
import { UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import {
  CareersService,
  departmentKey,
  groupDepartments,
  PublicJobPosting,
} from '../../core/careers';
import { Pager, pageOf } from '../../shared/pager';
import { CareersSide } from './careers-side';
import { RoleCard } from './role-card';

/** Roles per page on the careers list. */
const PAGE_SIZE = 10;
/** Department chips before the rest go into the More menu. */
export const CHIPS_SHOWN = 5;

export enum RoleSort {
  NEWEST = 'newest',
  OLDEST = 'oldest',
  TITLE = 'title',
}

/** Dot colours for the department chips, in order. */
const DOT_COLORS = [
  '#5ecde4',
  '#f472b6',
  '#8d84ea',
  '#60a5fa',
  '#fb923c',
  '#4ade80',
];

/**
 * Public careers page: every open role, searchable and filtered by
 * department, with the signed-in applicant's own applications beside them.
 */
@Component({
  selector: 'app-careers',
  imports: [CareersSide, Pager, ReactiveFormsModule, RoleCard],
  templateUrl: './careers.html',
  styleUrl: './careers.scss',
})
export class Careers implements OnInit {
  private readonly careers = inject(CareersService);
  private readonly applicationsApi = inject(ApplicationsService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly postings = signal<PublicJobPosting[]>([]);
  /** A department key (see departmentKey), or null for all. */
  protected readonly department = signal<string | null>(null);
  protected readonly sort = signal<RoleSort>(RoleSort.NEWEST);
  /** The applicant's own applications; null when not signed in as one. */
  protected readonly mine = signal<MyApplication[] | null>(null);

  protected readonly RoleSort = RoleSort;

  protected readonly searchControl = new FormControl('', {
    nonNullable: true,
  });
  private readonly query = toSignal(this.searchControl.valueChanges, {
    initialValue: '',
  });

  protected readonly departments = computed(() =>
    groupDepartments(this.postings()),
  );
  /**
   * The departments shown as chips: all of them when there are few, else
   * the busiest five (A to Z). A department picked from More takes the last
   * spot while it's selected, so the active filter is always visible.
   */
  protected readonly chipDepartments = computed(() => {
    const all = this.departments();
    if (all.length <= CHIPS_SHOWN) return all;
    const top = [...all]
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, CHIPS_SHOWN);
    const picked = all.find((d) => d.key === this.department());
    if (picked && !top.includes(picked)) top[CHIPS_SHOWN - 1] = picked;
    return top.sort((a, b) => a.label.localeCompare(b.label));
  });
  /** Everything not shown as a chip, for the More menu. */
  protected readonly moreDepartments = computed(() => {
    const shown = new Set(this.chipDepartments().map((d) => d.key));
    return this.departments().filter((d) => !shown.has(d.key));
  });
  protected readonly listTitle = computed(() => {
    const key = this.department();
    return this.departments().find((d) => d.key === key)?.label ?? 'All roles';
  });

  protected readonly visible = computed(() => {
    const q = this.query().trim().toLowerCase();
    const key = this.department();
    const matches = this.postings().filter(
      (p: PublicJobPosting) =>
        (!key || departmentKey(p.department) === key) &&
        (!q ||
          [p.title, p.department, p.location, p.requirements].some(
            (text: string) => text.toLowerCase().includes(q),
          )),
    );
    return sortRoles(matches, this.sort());
  });

  protected readonly pageSize = PAGE_SIZE;
  /** Back to the first page whenever the search, department or sort changes. */
  protected readonly page = linkedSignal({
    source: () => [this.query(), this.department(), this.sort()],
    computation: () => 1,
  });
  protected readonly pagePostings = computed(() =>
    pageOf(this.visible(), this.page(), PAGE_SIZE),
  );

  /** Posting id → the applicant's application to it. */
  private readonly appliedTo = computed(
    () =>
      new Map(
        (this.mine() ?? []).map((a: MyApplication) => [a.job_posting_id, a]),
      ),
  );

  constructor() {
    // The session loads a moment after the page; fetch once it's there.
    effect(() => {
      if (this.auth.hasRole(UserRole.APPLICANT)) {
        untracked(() => this.loadMine());
      } else {
        this.mine.set(null);
      }
    });
    // Status changes from the hiring team show up in the sidebar card.
    autoRefresh(() => {
      if (this.auth.hasRole(UserRole.APPLICANT)) this.loadMine(true);
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.careers
      .listOpen()
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list: PublicJobPosting[]) => this.postings.set(list),
        error: (err: unknown) =>
          this.loadError.set(
            apiErrorMessage(err, 'Could not load open roles.'),
          ),
      });
  }

  protected applicationFor(posting: PublicJobPosting): MyApplication | null {
    return this.appliedTo().get(posting.id) ?? null;
  }

  protected pickDepartment(key: string | null): void {
    this.department.set(key);
  }

  /** Same colour for a department wherever it shows. */
  protected dotColor(key: string): string {
    const index = this.departments().findIndex((d) => d.key === key);
    return DOT_COLORS[Math.max(0, index) % DOT_COLORS.length];
  }

  /** Picks from the More menu, then shows "More" again. */
  protected pickMore(menu: HTMLSelectElement): void {
    if (menu.value) this.pickDepartment(menu.value);
    menu.value = '';
  }

  protected clearFilters(): void {
    this.searchControl.setValue('');
    this.department.set(null);
  }

  /** `isBackground`: a timed check, which keeps the card if it fails. */
  private loadMine(isBackground = false): void {
    this.applicationsApi
      .getMine()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list: MyApplication[]) => this.mine.set(list),
        // The roles still show; only the sidebar card is left empty.
        error: () => {
          if (!isBackground) this.mine.set([]);
        },
      });
  }
}

function sortRoles(
  postings: PublicJobPosting[],
  sort: RoleSort,
): PublicJobPosting[] {
  const byDate = (a: PublicJobPosting, b: PublicJobPosting) =>
    Date.parse(b.created_at) - Date.parse(a.created_at);
  return [...postings].sort((a, b) => {
    if (sort === RoleSort.TITLE) return a.title.localeCompare(b.title);
    return sort === RoleSort.OLDEST ? -byDate(a, b) : byDate(a, b);
  });
}
