import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../../core/api/api-error';
import {
  ActivityEvent,
  ActivityService,
  activityText,
} from '../../../core/applications';

/** Shown before "Show all". */
const SHOWN = 5;

/**
 * Who did what to this application, newest first: moves, emails, interviews,
 * recommendations, and the applicant's own answers. Read-only.
 */
@Component({
  selector: 'app-activity-log',
  imports: [DatePipe],
  templateUrl: './activity-log.html',
  styleUrl: './activity-log.scss',
})
export class ActivityLog {
  private readonly api = inject(ActivityService);
  private readonly destroyRef = inject(DestroyRef);

  readonly applicationId = input.required<number>();
  /** Bump to reload, e.g. after a move on the page. */
  readonly version = input(0);

  protected readonly text = activityText;
  protected readonly events = signal<ActivityEvent[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly showAll = signal(false);

  protected readonly newestFirst = computed(() => [...this.events()].reverse());
  protected readonly shown = computed(() =>
    this.showAll() ? this.newestFirst() : this.newestFirst().slice(0, SHOWN),
  );
  protected readonly hidden = computed(
    () => this.newestFirst().length - this.shown().length,
  );

  constructor() {
    effect(() => {
      const id = this.applicationId();
      this.version();
      untracked(() => this.load(id));
    });
  }

  load(id = this.applicationId()): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.api
      .list(id)
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list: ActivityEvent[]) => this.events.set(list),
        error: (err: unknown) =>
          this.loadError.set(
            apiErrorMessage(err, 'Could not load the activity.'),
          ),
      });
  }
}
