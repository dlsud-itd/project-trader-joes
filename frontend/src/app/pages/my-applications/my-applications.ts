import {
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import {
  APPLICANT_STEPS,
  ApplicationsService,
  MyApplication,
  statusStep,
  statusTone,
} from '../../core/applications';
import { timeAgo } from '../../core/reviews';

/**
 * The signed-in applicant's own applications and where each one stands.
 * Each card opens the role; a back link returns to the open roles.
 */
@Component({
  selector: 'app-my-applications',
  imports: [RouterLink],
  templateUrl: './my-applications.html',
  styleUrl: './my-applications.scss',
})
export class MyApplications implements OnInit {
  private readonly applicationsService = inject(ApplicationsService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly careersPath = AppPath.CAREERS;
  protected readonly steps = APPLICANT_STEPS;
  protected readonly statusStep = statusStep;
  protected readonly statusTone = statusTone;
  protected readonly timeAgo = timeAgo;

  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly applications = signal<MyApplication[]>([]);
  /** Still moving: not closed or declined. */
  protected readonly inProgress = computed(
    () =>
      this.applications().filter(
        (a: MyApplication) => statusStep(a.status) !== -1,
      ).length,
  );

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
}
