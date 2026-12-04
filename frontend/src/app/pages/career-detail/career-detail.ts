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
import { Meta, Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { InterviewNote } from '../../shared/interview-note';
import {
  APPLICANT_STEPS,
  ApplicationsService,
  MyApplication,
  statusNote,
  statusStep,
  statusTone,
} from '../../core/applications';
import { UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { CareersService, PublicJobPosting } from '../../core/careers';
import {
  JobPostingStatus,
  splitRequirements,
  formatPay,
} from '../../core/job-postings';

/** About 160 characters: what search results show under the title. */
const SUMMARY_MAX = 160;

/** "Junior Developer in Dasmariñas, Cavite. We are looking for…" */
export function jobSummary(
  posting: Pick<PublicJobPosting, 'title' | 'location' | 'description'>,
): string {
  const text = `${posting.title} in ${posting.location}. ${posting.description}`
    .replace(/\s+/g, ' ')
    .trim();
  return text.length <= SUMMARY_MAX
    ? text
    : `${text.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
}

/** Public page for one open role: description, requirements, Apply. */
@Component({
  selector: 'app-career-detail',
  imports: [DatePipe, RouterLink, InterviewNote],
  templateUrl: './career-detail.html',
  styleUrl: './career-detail.scss',
})
export class CareerDetail implements OnInit {
  private readonly careers = inject(CareersService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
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
    return status ? statusNote(status) : null;
  });

  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly isUnavailable = signal(false);
  protected readonly posting = signal<PublicJobPosting | null>(null);
  /** "₱25,000 – ₱35,000 a month"; null when the posting gives no pay. */
  protected readonly pay = computed(() => {
    const p = this.posting();
    return p ? formatPay(p.salary_min, p.salary_max) : null;
  });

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
          // For search engines, which do run the app. Put the site-wide
          // text back when leaving, so other pages don't keep this job's.
          const siteWide = this.meta.getTag('name="description"')?.content;
          if (siteWide) {
            this.destroyRef.onDestroy(() =>
              this.meta.updateTag({ name: 'description', content: siteWide }),
            );
          }
          this.meta.updateTag({
            name: 'description',
            content: jobSummary(posting),
          });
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
