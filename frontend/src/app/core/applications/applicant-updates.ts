import { computed, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { MyApplication } from './applications.models';
import { ApplicationsService } from './applications.service';

/** Saved per account, so a shared computer doesn't mix two applicants. */
export const SEEN_STORAGE_PREFIX = 'tf-seen-applications:';

/** What counts as a change: a new status, or a new interview time. */
export function updateKey(app: MyApplication): string {
  return `${app.status}|${app.next_interview?.scheduled_at ?? ''}`;
}

type SeenMap = Record<number, string>;

/**
 * Which of the applicant's applications changed since they last opened
 * My applications, for the badge in the careers header. Remembered in this
 * browser only. The first time, everything counts as already seen.
 */
@Injectable({ providedIn: 'root' })
export class ApplicantUpdates {
  private readonly api = inject(ApplicationsService);
  private readonly auth = inject(AuthService);

  private readonly mine = signal<MyApplication[]>([]);
  private readonly seen = signal<SeenMap>({});

  /** Applications whose status or interview changed since last seen. */
  readonly changedIds = computed(() => {
    const seen = this.seen();
    return new Set(
      this.mine()
        .filter((a: MyApplication) => seen[a.id] !== updateKey(a))
        .map((a: MyApplication) => a.id),
    );
  });

  /** Changed ones, plus offers still waiting for an answer. */
  readonly count = computed(
    () =>
      new Set([
        ...this.changedIds(),
        ...this.mine()
          .filter((a: MyApplication) => a.can_respond)
          .map((a: MyApplication) => a.id),
      ]).size,
  );

  /** Loads the applicant's applications; a failure just shows no badge. */
  refresh(): void {
    this.api.getMine().subscribe({
      next: (list: MyApplication[]) => this.set(list),
      error: () => this.set([]),
    });
  }

  /** Takes a list loaded elsewhere (My applications). */
  set(list: MyApplication[]): void {
    const stored = this.read();
    this.mine.set(list);
    if (stored) {
      this.seen.set(stored);
    } else {
      // First visit: nothing is "new" yet.
      this.markSeen();
    }
  }

  /** Everything showing now counts as seen. */
  markSeen(): void {
    const seen: SeenMap = {};
    for (const app of this.mine()) seen[app.id] = updateKey(app);
    this.seen.set(seen);
    const key = this.storageKey();
    if (key) localStorage.setItem(key, JSON.stringify(seen));
  }

  private read(): SeenMap | null {
    const key = this.storageKey();
    if (!key) return null;
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null');
      return value && typeof value === 'object' ? (value as SeenMap) : null;
    } catch {
      return null;
    }
  }

  private storageKey(): string | null {
    const id = this.auth.user()?.id;
    return id === undefined ? null : `${SEEN_STORAGE_PREFIX}${id}`;
  }
}
