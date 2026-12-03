import {
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import {
  ACTIVE_COLUMNS,
  ApplicantColumn,
  ApplicationsService,
  CLOSED_COLUMNS,
  MyApplication,
  statusTone,
} from '../../core/applications';
import { timeAgo } from '../../core/reviews';

/** Which applications the board shows. */
export enum MineTab {
  ACTIVE = 'active',
  CLOSED = 'closed',
  ALL = 'all',
}

const TAB_COLUMNS: Record<MineTab, readonly ApplicantColumn[]> = {
  [MineTab.ACTIVE]: ACTIVE_COLUMNS,
  [MineTab.CLOSED]: CLOSED_COLUMNS,
  [MineTab.ALL]: [...ACTIVE_COLUMNS, ...CLOSED_COLUMNS],
};

/** A board column with the applications in it. */
type BoardColumn = ApplicantColumn & { rows: MyApplication[] };

/**
 * The signed-in applicant's applications as a board: one column per status
 * (Offers, Interviews, Under review, Waiting for review), each scrolling on
 * its own. Tabs switch to closed ones; search narrows by role or department.
 * Each card opens the role.
 */
@Component({
  selector: 'app-my-applications',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './my-applications.html',
  styleUrl: './my-applications.scss',
})
export class MyApplications implements OnInit {
  private readonly applicationsService = inject(ApplicationsService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly careersPath = AppPath.CAREERS;
  protected readonly statusTone = statusTone;
  protected readonly timeAgo = timeAgo;
  protected readonly MineTab = MineTab;

  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly applications = signal<MyApplication[]>([]);
  protected readonly tab = signal<MineTab>(MineTab.ACTIVE);

  protected readonly searchControl = new FormControl('', {
    nonNullable: true,
  });
  private readonly query = toSignal(this.searchControl.valueChanges, {
    initialValue: '',
  });

  /** How many applications each tab holds (before searching). */
  protected readonly counts = computed(() => {
    const count = (columns: readonly ApplicantColumn[]) =>
      this.applications().filter((a: MyApplication) =>
        columns.some((c: ApplicantColumn) => c.status === a.status),
      ).length;
    return {
      [MineTab.ACTIVE]: count(ACTIVE_COLUMNS),
      [MineTab.CLOSED]: count(CLOSED_COLUMNS),
      [MineTab.ALL]: this.applications().length,
    };
  });

  protected readonly columns = computed<BoardColumn[]>(() => {
    const q = this.query().trim().toLowerCase();
    const matches = this.applications().filter(
      (a: MyApplication) =>
        !q ||
        a.posting_title.toLowerCase().includes(q) ||
        a.posting_department.toLowerCase().includes(q),
    );
    return TAB_COLUMNS[this.tab()].map((column: ApplicantColumn) => ({
      ...column,
      rows: matches.filter((a: MyApplication) => a.status === column.status),
    }));
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.applicationsService
      .getMine()
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list: MyApplication[]) => this.applications.set(list),
        error: (err: unknown) =>
          this.loadError.set(
            apiErrorMessage(err, 'Could not load your applications.'),
          ),
      });
  }

  /** "Frontend Developer" → "FD". */
  protected initials(title: string): string {
    return title
      .split(/\s+/)
      .filter((word: string) => /^[A-Za-z]/.test(word))
      .slice(0, 2)
      .map((word: string) => word[0].toUpperCase())
      .join('');
  }
}
