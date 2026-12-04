import { DatePipe } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, finalize, map, of } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import {
  ACTIVITY_KINDS,
  ActivityService,
  ActivityType,
  AuditEvent,
  AuditFilters,
  AuditPage,
  auditText,
} from '../../core/applications';
import { UserRole } from '../../core/auth/auth.models';
import { JobPosting, JobPostingsService } from '../../core/job-postings';
import { UsersService } from '../../core/users';

/**
 * Activity log (managers): everything that happened to every applicant,
 * newest first — who moved, scheduled, recommended, or approved whom, and
 * when. Filter by staff member, posting, kind, and dates, and download
 * what matches as an Excel file.
 */
@Component({
  selector: 'app-audit-log',
  imports: [DatePipe, RouterLink],
  templateUrl: './audit-log.html',
  styleUrl: './audit-log.scss',
})
export class AuditLog {
  private readonly api = inject(ActivityService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly kinds = ACTIVITY_KINDS;
  protected readonly profilePath = AppPath.APPLICATIONS;
  protected readonly text = auditText;

  /** Staff for the "Who" filter; applicants never act as staff. */
  protected readonly staff = toSignal(
    inject(UsersService)
      .list()
      .pipe(
        map((users) =>
          users
            .filter((u) => u.role !== UserRole.APPLICANT)
            .map((u) => ({
              id: u.id,
              name: `${u.first_name} ${u.last_name}`.trim(),
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        ),
        catchError(() => of([])),
      ),
    { initialValue: [] },
  );
  protected readonly postings = toSignal(
    inject(JobPostingsService)
      .list()
      .pipe(
        map((list: JobPosting[]) =>
          [...list].sort((a, b) => a.title.localeCompare(b.title)),
        ),
        catchError(() => of([] as JobPosting[])),
      ),
    { initialValue: [] as JobPosting[] },
  );

  protected readonly filters = signal<AuditFilters>({});
  protected readonly events = signal<AuditEvent[]>([]);
  protected readonly nextBefore = signal<number | null>(null);
  protected readonly isLoading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly isExporting = signal(false);
  /** Says when the download left rows out. */
  protected readonly exportNote = signal<string | null>(null);
  protected readonly exportError = signal<string | null>(null);
  protected readonly isFiltered = computed(() =>
    Object.values(this.filters()).some((v) => v !== null && v !== ''),
  );

  /** Rows grouped by day, newest day first, for the day headings. */
  protected readonly days = computed(() => {
    const groups: { day: string; events: AuditEvent[] }[] = [];
    for (const e of this.events()) {
      const day = new Date(e.created_at).toDateString();
      const last = groups[groups.length - 1];
      if (last?.day === day) last.events.push(e);
      else groups.push({ day, events: [e] });
    }
    return groups;
  });

  constructor() {
    this.load();
  }

  /** A filter changed: start again from the newest. */
  protected setFilter<K extends keyof AuditFilters>(
    key: K,
    value: string,
  ): void {
    const parsed =
      value === ''
        ? null
        : key === 'actor_id' || key === 'posting_id'
          ? Number(value)
          : value;
    this.filters.update((f) => ({ ...f, [key]: parsed }));
    this.load();
  }

  protected clear(): void {
    this.filters.set({});
    this.load();
  }

  /** Downloads everything the filters match (not just what is loaded). */
  protected download(): void {
    if (this.isExporting()) return;
    this.isExporting.set(true);
    this.exportNote.set(null);
    this.exportError.set(null);
    this.api
      .exportExcel(this.filters())
      .pipe(
        finalize(() => this.isExporting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (res: HttpResponse<Blob>) => {
          if (!res.body) return;
          saveFile(res.body, fileNameOf(res) ?? 'activity-log.xlsx');
          if (res.headers.get('X-Rows-Left-Out') === 'true') {
            this.exportNote.set(
              'Only the newest 5,000 rows were included. Pick dates to get older ones.',
            );
          }
        },
        error: () =>
          this.exportError.set('Could not make the file. Try again.'),
      });
  }

  /** "Today", "Yesterday", or the date, for a day heading. */
  protected dayLabel(at: string): string {
    const day = new Date(at);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (sameDay(day, today)) return 'Today';
    if (sameDay(day, yesterday)) return 'Yesterday';
    return day.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      ...(day.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
    });
  }

  protected toneOf(e: AuditEvent): Tone {
    return toneOf(e);
  }

  protected iconOf(e: AuditEvent): string {
    return ICONS[iconKey(e)];
  }

  /** The kind, said of one row: "Stage move", not "Stage moves". */
  protected rowKind(type: ActivityType): string {
    if (type === 'stage_changed') return 'Stage move';
    if (type === 'applicant_message') return 'Message';
    return this.kindOf(type);
  }

  protected kindOf(type: ActivityType): string {
    return this.kinds.find((k) => k.type === type)?.label ?? type;
  }

  /** First page, or the next older one when `more` is set. */
  protected load(more = false): void {
    if (this.isLoading()) return;
    this.isLoading.set(true);
    this.loadError.set(null);
    this.api
      .listAll({
        ...this.filters(),
        before: more ? this.nextBefore() : null,
      })
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (page: AuditPage) => {
          this.events.update((list) =>
            more ? [...list, ...page.events] : page.events,
          );
          this.nextBefore.set(page.next_before);
        },
        error: (err: unknown) =>
          this.loadError.set(
            apiErrorMessage(err, 'Could not load the activity log. Try again.'),
          ),
      });
  }
}

/** The file name the server picked, e.g. "activity-log-2026-12-03.xlsx". */
function fileNameOf(res: HttpResponse<Blob>): string | null {
  const header = res.headers.get('Content-Disposition') ?? '';
  return /filename="([^"]+)"/.exec(header)?.[1] ?? null;
}

/** Hands a file to the browser's download. */
function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function sameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString();
}

/** The colour of a row's icon. */
export type Tone = 'good' | 'bad' | 'warn' | 'info' | 'plain';

export function toneOf(e: AuditEvent): Tone {
  switch (e.type) {
    case 'stage_changed':
      if (e.to_stage === 'Rejected' || e.to_stage === 'Declined') return 'bad';
      return e.to_stage === 'Offer' || e.to_stage === 'Hired'
        ? 'good'
        : 'plain';
    case 'offer_accepted':
    case 'recommendation_approved':
      return 'good';
    case 'offer_declined':
    case 'recommendation_not_approved':
    case 'interview_cancelled':
      return 'bad';
    case 'offer_recommended':
    case 'recommendation_withdrawn':
      return 'warn';
    case 'interview_scheduled':
    case 'interview_rescheduled':
    case 'applicant_message':
      return 'info';
    default:
      return 'plain';
  }
}

type IconKey =
  'plus' | 'move' | 'calendar' | 'star' | 'check' | 'cross' | 'chat';

function iconKey(e: AuditEvent): IconKey {
  switch (e.type) {
    case 'applied':
      return 'plus';
    case 'interview_scheduled':
    case 'interview_rescheduled':
    case 'interview_cancelled':
      return 'calendar';
    case 'offer_recommended':
    case 'recommendation_withdrawn':
      return 'star';
    case 'offer_accepted':
    case 'recommendation_approved':
      return 'check';
    case 'offer_declined':
    case 'recommendation_not_approved':
      return 'cross';
    case 'applicant_message':
      return 'chat';
    default:
      return toneOf(e) === 'bad' ? 'cross' : 'move';
  }
}

/** 16×16 line icons, drawn with a stroke. */
const ICONS: Record<IconKey, string> = {
  plus: 'M8 3.5v9M3.5 8h9',
  move: 'M3 8h9M8.5 4.5 12 8l-3.5 3.5',
  calendar: 'M3 4.5h10v8.5H3zM3 7.5h10M5.5 2.5v3M10.5 2.5v3',
  star: 'm8 2.5 1.7 3.6 3.8.5-2.8 2.6.7 3.8L8 11.2 4.6 13l.7-3.8-2.8-2.6 3.8-.5z',
  check: 'm3.5 8.5 3 3 6-6.5',
  cross: 'm4.5 4.5 7 7m0-7-7 7',
  chat: 'M3 3.5h10v7H7l-3 2.5v-2.5H3z',
};
