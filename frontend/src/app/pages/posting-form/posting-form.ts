import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  HostListener,
  inject,
  input,
  OnInit,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  FormControlName,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, finalize, map, of } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import {
  EMPLOYMENT_TYPES,
  EmploymentType,
  formatPay,
  JobPosting,
  JobPostingInput,
  JobPostingStatus,
  JobPostingsService,
  PostingLimit,
  SALARY_LIMIT,
  splitRequirements,
  WORK_SETUPS,
  WorkSetup,
} from '../../core/job-postings';

/** A whole number of pesos, 0 to the API's limit; empty is fine. */
const PAY_VALIDATORS = [
  Validators.min(0),
  Validators.max(SALARY_LIMIT),
  Validators.pattern(/^\d+$/),
];

/** The top of the pay range can't be below the bottom. */
function payRangeValid(group: AbstractControl): { payRange: true } | null {
  const { salary_min, salary_max } = (group as FormGroup).getRawValue() as {
    salary_min: number | null;
    salary_max: number | null;
  };
  return salary_min !== null &&
    salary_max !== null &&
    Number(salary_max) < Number(salary_min)
    ? { payRange: true }
    : null;
}

/** An empty number input gives null or ''; keep only real numbers. */
function payValue(value: number | string | null): number | null {
  if (value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
/** List markers pasted from documents: "- ", "* ", "• ", "1. ", "2) ". */
const LIST_MARKER = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** One requirement per non-blank line, without pasted list markers. */
function requirementLines(text: string | null | undefined): string[] {
  return splitRequirements(text)
    .map((line: string) => line.replace(LIST_MARKER, '').trim())
    .filter(Boolean);
}

type RequirementsError = { requirements: string } | null;

/** 1 to 25 lines, each short enough for the AI prompt. */
function requirementsValid(
  control: AbstractControl<string>,
): RequirementsError {
  const lines = requirementLines(control.value);
  if (!lines.length) {
    return { requirements: 'Add at least one requirement.' };
  }
  if (lines.length > PostingLimit.REQUIREMENTS_MAX) {
    return {
      requirements: `Keep it to ${PostingLimit.REQUIREMENTS_MAX} requirements or fewer.`,
    };
  }
  const tooLong = lines.findIndex(
    (line: string) => line.length > PostingLimit.REQUIREMENT_LENGTH_MAX,
  );
  return tooLong === -1
    ? null
    : {
        requirements:
          `Requirement ${tooLong + 1} is too long. Keep each one under ` +
          `${PostingLimit.REQUIREMENT_LENGTH_MAX} characters.`,
      };
}

/**
 * Create (/postings/new) and edit (/postings/:id/edit) a job posting.
 * Managers only. Requirements become the AI screening criteria in Sprint 3.
 */
@Component({
  selector: 'app-posting-form',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './posting-form.html',
  styleUrl: './posting-form.scss',
})
export class PostingForm implements OnInit {
  private readonly postings = inject(JobPostingsService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Route param; absent when creating. */
  readonly id = input<string>();

  protected readonly limit = PostingLimit;
  protected readonly salaryLimit = SALARY_LIMIT;
  protected readonly employmentTypes = EMPLOYMENT_TYPES;
  protected readonly workSetups = WORK_SETUPS;
  protected readonly status = JobPostingStatus;
  protected readonly isEditing = computed(() => this.id() !== undefined);
  protected readonly isLoading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly isSaving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly original = signal<JobPosting | null>(null);
  protected readonly departments = signal<string[]>([]);

  protected readonly form = inject(FormBuilder).nonNullable.group(
    {
      title: [
        '',
        {
          validators: [
            Validators.required,
            Validators.minLength(PostingLimit.TITLE_MIN),
            Validators.maxLength(PostingLimit.TITLE_MAX),
          ],
        },
      ],
      department: [
        '',
        {
          validators: [
            Validators.required,
            Validators.maxLength(PostingLimit.DEPARTMENT_MAX),
          ],
        },
      ],
      location: [
        '',
        {
          validators: [
            Validators.required,
            Validators.maxLength(PostingLimit.LOCATION_MAX),
          ],
        },
      ],
      description: [
        '',
        {
          validators: [
            Validators.required,
            Validators.minLength(PostingLimit.DESCRIPTION_MIN),
            Validators.maxLength(PostingLimit.DESCRIPTION_MAX),
          ],
        },
      ],
      requirements: ['', { validators: [requirementsValid] }],
      salary_min: [null as number | null, { validators: PAY_VALIDATORS }],
      salary_max: [null as number | null, { validators: PAY_VALIDATORS }],
      employment_type: [null as EmploymentType | null],
      work_setup: [null as WorkSetup | null],
      status: [JobPostingStatus.OPEN],
    },
    { validators: [payRangeValid] },
  );

  /** Drives the live preview. */
  protected readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  protected readonly preview = computed(() => {
    const merged = { ...this.form.getRawValue(), ...this.value() };
    return {
      ...merged,
      requirements: requirementLines(merged.requirements),
      pay: formatPay(payValue(merged.salary_min), payValue(merged.salary_max)),
    };
  });
  protected readonly requirementCount = computed(
    () => this.preview().requirements.length,
  );
  protected readonly descriptionLength = computed(
    () => (this.value().description ?? '').trim().length,
  );

  /** Every form field, in page order, to find the first invalid one. */
  private readonly fields = viewChildren(FormControlName);
  private readonly fieldElements = viewChildren(FormControlName, {
    read: ElementRef<HTMLElement>,
  });

  private readonly publishDialog =
    viewChild<ElementRef<HTMLDialogElement>>('publishDialog');

  private isSaved = false;

  /**
   * Saving puts the posting on the careers page: a new open posting, or a
   * closed one being opened. Asked first, since applicants see it at once.
   */
  protected readonly goesLive = computed(
    () =>
      this.value().status === JobPostingStatus.OPEN &&
      this.original()?.status !== JobPostingStatus.OPEN,
  );

  ngOnInit(): void {
    this.loadDepartments();
    this.retryLoad();
  }

  /** Loads the posting being edited; also "Try again" after a failure. */
  retryLoad(): void {
    const id = this.id();
    if (id !== undefined) this.loadPosting(Number(id));
  }

  /** The pay range is the wrong way round, once either end was touched. */
  protected hasPayRangeError(): boolean {
    const { salary_min, salary_max } = this.form.controls;
    const isTouched =
      salary_min.touched ||
      salary_min.dirty ||
      salary_max.touched ||
      salary_max.dirty;
    return this.form.hasError('payRange') && isTouched;
  }

  hasFieldError(field: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || control.dirty);
  }

  /** Used by the unsaved-changes guard and the browser's leave-page prompt. */
  hasUnsavedChanges(): boolean {
    return this.form.dirty && !this.isSaved;
  }

  @HostListener('window:beforeunload', ['$event'])
  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) event.preventDefault();
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.focusFirstInvalid();
      return;
    }
    if (this.goesLive()) {
      this.publishDialog()?.nativeElement.showModal();
      return;
    }
    this.save();
  }

  /** "Publish" in the confirm dialog. */
  protected confirmPublish(): void {
    this.publishDialog()?.nativeElement.close();
    this.save();
  }

  protected cancelPublish(): void {
    this.publishDialog()?.nativeElement.close();
  }

  private save(): void {
    this.isSaving.set(true);
    this.error.set(null);
    const body = this.payload();
    const id = this.original()?.id;
    const request = id
      ? this.postings.update(id, body)
      : this.postings.create(body as JobPostingInput);

    request
      .pipe(
        finalize(() => this.isSaving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ job_posting }) => {
          this.isSaved = true;
          void this.router.navigate(['/postings'], {
            queryParams: {
              saved: job_posting.id,
              action: id ? 'updated' : 'created',
            },
          });
        },
        error: (err: unknown) =>
          this.error.set(apiErrorMessage(err, 'Could not save the posting.')),
      });
  }

  /** Existing departments become suggestions, so names stay consistent. */
  private loadDepartments(): void {
    this.postings
      .list()
      .pipe(
        map((all: JobPosting[]) =>
          [...new Set(all.map((p: JobPosting) => p.department))].sort(),
        ),
        catchError(() => of([])),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((names: string[]) => this.departments.set(names));
  }

  private loadPosting(id: number): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.postings
      .get(id)
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (posting: JobPosting) => {
          this.original.set(posting);
          this.form.reset({
            title: posting.title,
            department: posting.department,
            location: posting.location,
            description: posting.description,
            requirements: posting.requirements,
            salary_min: posting.salary_min,
            salary_max: posting.salary_max,
            employment_type: posting.employment_type,
            work_setup: posting.work_setup,
            status: posting.status,
          });
        },
        error: (err: unknown) =>
          this.loadError.set(
            apiErrorMessage(err, 'Could not load this posting.'),
          ),
      });
  }

  /** Moves the cursor to the first field with an error. */
  private focusFirstInvalid(): void {
    // A reversed pay range is an error on the form, not one field.
    const index = this.fields().findIndex(
      (field: FormControlName) =>
        field.invalid ||
        (field.name === 'salary_max' && this.form.hasError('payRange')),
    );
    if (index !== -1) this.fieldElements()[index].nativeElement.focus();
  }

  /** When editing, send only the fields that changed. */
  private payload(): Partial<JobPostingInput> {
    const raw = this.form.getRawValue();
    const current: JobPostingInput = {
      title: raw.title.trim(),
      department: raw.department.trim(),
      location: raw.location.trim(),
      description: raw.description.trim(),
      requirements: requirementLines(raw.requirements).join('\n'),
      salary_min: payValue(raw.salary_min),
      salary_max: payValue(raw.salary_max),
      employment_type: raw.employment_type || null,
      work_setup: raw.work_setup || null,
      status: raw.status,
    };
    const before = this.original();
    if (!before) return current;
    return Object.fromEntries(
      Object.entries(current).filter(
        ([key, value]: [string, unknown]) =>
          before[key as keyof JobPosting] !== value,
      ),
    );
  }
}
