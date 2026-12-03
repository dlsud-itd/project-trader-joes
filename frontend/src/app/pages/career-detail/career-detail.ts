import { DatePipe } from '@angular/common';
import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  OnInit,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import {
  ACTIVE_COLUMNS,
  APPLICANT_STEPS,
  ApplicationsService,
  MyApplication,
  statusStep,
  statusTone,
} from '../../core/applications';
import { UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { CareersService, PublicJobPosting } from '../../core/careers';
import { JobPostingStatus, splitRequirements } from '../../core/job-postings';

/** Public page for one open role: description, requirements, Apply. */
@Component({
  selector: 'app-career-detail',
  imports: [DatePipe, RouterLink],
  templateUrl: './career-detail.html',
  styleUrl: './career-detail.scss',
})
export class CareerDetail implements OnInit {
  private readonly careers = inject(CareersService);
  private readonly title = inject(Title);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly applicationsApi = inject(ApplicationsService);

  /** Applying needs an applicant account; visitors sign in first. */
  protected readonly isApplicant = computed(() =>
    this.auth.hasRole(UserRole.APPLICANT),
  );

  /** From the route: /careers/:id */
  readonly id = input.required<string>();
  /** ?from=applications when opened from My applications. */
  readonly from = input<string>();

  /** Back to where they came from: My applications or the open roles. */
  protected readonly back = computed(() =>
    this.from() === 'applications'
      ? { label: 'My applications', path: AppPath.MY_APPLICATIONS }
      : { label: 'Open roles', path: AppPath.CAREERS },
  );
  /** Kept on the Apply link, so Back to the role still knows the way. */
  protected readonly fromParams = computed(() => ({
    from: this.from() || null,
  }));
  protected readonly isCopied = signal(false);
  protected readonly steps = APPLICANT_STEPS;
  protected readonly statusStep = statusStep;

  /** The applicant's application to this role, if they already applied. */
  protected readonly myApplication = signal<MyApplication | null>(null);
  protected readonly statusTone = statusTone;
  /** "Check your email for the schedule", for offers and interviews. */
  protected readonly nextNote = computed(() => {
    const status = this.myApplication()?.status;
    return ACTIVE_COLUMNS.find((c) => c.status === status)?.note ?? null;
  });

  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly isUnavailable = signal(false);
  protected readonly posting = signal<PublicJobPosting | null>(null);

  protected readonly requirements = computed(() =>
    splitRequirements(this.posting()?.requirements),
  );

  constructor() {
    // Once the session is known: did this applicant already apply here?
    effect(() => {
      const id = Number(this.id());
      if (!this.auth.hasRole(UserRole.APPLICANT)) {
        this.myApplication.set(null);
        return;
      }
      untracked(() =>
        this.applicationsApi
          .getMine()
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (list: MyApplication[]) =>
              this.myApplication.set(
                list.find((a: MyApplication) => a.job_posting_id === id) ??
                  null,
              ),
            // Without it the page just offers Apply as usual.
            error: () => this.myApplication.set(null),
          }),
      );
    });
  }

  ngOnInit(): void {
    this.load();
  }

  /** Copies the role's public link, e.g. to share it. */
  protected copyLink(): void {
    const url = `${location.origin}${AppPath.CAREERS}/${this.id()}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() => {
        this.isCopied.set(true);
        setTimeout(() => this.isCopied.set(false), 2000);
      })
      .catch(() => undefined);
  }

  load(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.careers
      .get(Number(this.id()))
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (posting: PublicJobPosting) => {
          // Signed-in staff can fetch closed postings; visitors get a 404.
          if (posting.status !== JobPostingStatus.OPEN) {
            this.isUnavailable.set(true);
            return;
          }
          this.posting.set(posting);
          this.title.setTitle(`${posting.title} · Careers · TalentFlow`);
        },
        error: (err: unknown) => {
          const isNotFound =
            err instanceof HttpErrorResponse &&
            err.status === HttpStatusCode.NotFound;
          if (isNotFound) {
            this.isUnavailable.set(true);
          } else {
            this.loadError.set(
              apiErrorMessage(err, 'Could not load this role.'),
            );
          }
        },
      });
  }
}
