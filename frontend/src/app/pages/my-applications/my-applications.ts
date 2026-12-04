import { DatePipe } from '@angular/common';
import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AppPath } from '../../core/app-paths';
import { autoRefresh } from '../../core/auto-refresh';
import {
  ACTIVE_COLUMNS,
  ApplicantColumn,
  ApplicantStatus,
  ApplicantUpdates,
  ApplicationsService,
  CLOSED_COLUMNS,
  inColumn,
  MyApplication,
  OfferResponse,
  statusNote,
  statusTone,
} from '../../core/applications';
import { AuthService } from '../../core/auth/auth.service';
import { CareersService } from '../../core/careers/careers.service';
import { timeAgo } from '../../core/reviews';
import { InterviewNote } from '../../shared/interview-note';
import { RESUME_ACCEPT, resumeFileError } from '../../shared/resume-input';
import { OfferCompare } from './offer-compare';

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

/** The answer waiting in the confirm dialog. */
type PendingAnswer = { app: MyApplication; response: OfferResponse };

/** Same limits as the API (ContactTeamDto). */
export const CONTACT_MIN_LENGTH = 10;
export const CONTACT_MAX_LENGTH = 2000;
export const CONTACT_FAILED_MESSAGE =
  'Could not send your message. Check your connection and try again.';

export const RESUME_FAILED_MESSAGE =
  'Could not upload your resume. Check your connection and try again.';
export const RESUME_ADDED_MESSAGE =
  'Resume added. The hiring team can review your application now.';

export const ANSWER_FAILED_MESSAGE =
  'Could not send your answer. Check your connection and try again.';

/** How long the "you accepted" notice stays. */
const NOTICE_MS = 8000;

/**
 * The signed-in applicant's applications as a board: one column per status
 * (Offers, Interviews, Under review, Waiting for review), each scrolling on
 * its own. Tabs switch to closed ones; search narrows by role or department.
 * Each card opens the role. An open offer has Accept and Decline, each with
 * a confirm step; declining moves it to Closed.
 */
@Component({
  selector: 'app-my-applications',
  imports: [
    DatePipe,
    InterviewNote,
    OfferCompare,
    ReactiveFormsModule,
    RouterLink,
  ],
  templateUrl: './my-applications.html',
  styleUrl: './my-applications.scss',
})
export class MyApplications implements OnInit {
  private readonly applicationsService = inject(ApplicationsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly careers = inject(CareersService);
  private readonly updates = inject(ApplicantUpdates);
  private readonly answerDialog =
    viewChild<ElementRef<HTMLDialogElement>>('answerDialog');
  private readonly contactDialog =
    viewChild<ElementRef<HTMLDialogElement>>('contactDialog');
  private readonly compareDialog =
    viewChild<ElementRef<HTMLDialogElement>>('compareDialog');

  protected readonly careersPath = AppPath.CAREERS;
  protected readonly statusTone = statusTone;
  protected readonly statusNote = statusNote;
  protected readonly timeAgo = timeAgo;
  protected readonly MineTab = MineTab;
  protected readonly OfferResponse = OfferResponse;
  protected readonly ACCEPTED = ApplicantStatus.OFFER_ACCEPTED;
  protected readonly OFFER = ApplicantStatus.OFFER;

  protected readonly isLoading = signal(true);
  protected readonly resumeAccept = RESUME_ACCEPT;
  /** The application whose missing resume is uploading now. */
  protected readonly uploadingId = signal<number | null>(null);
  /** Why adding a resume failed, by application id. */
  protected readonly resumeErrors = signal<Record<number, string>>({});
  protected readonly loadError = signal<string | null>(null);
  protected readonly applications = signal<MyApplication[]>([]);
  /** Changed since their last visit; tagged "Updated" until they leave. */
  protected readonly updatedIds = signal<ReadonlySet<number>>(new Set());
  protected readonly tab = signal<MineTab>(MineTab.ACTIVE);

  /** The offer answer being confirmed, and how sending it went. */
  protected readonly pending = signal<PendingAnswer | null>(null);
  protected readonly isAnswering = signal(false);
  protected readonly answerError = signal<string | null>(null);
  /** True once the offer can't be answered any more (409/404). */
  protected readonly isAnswerClosed = signal(false);
  /** Shown after answering, at the top of the page. */
  protected readonly notice = signal<string | null>(null);
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  /** Open offers and the accepted one: what Compare shows. */
  protected readonly offers = computed(() =>
    this.applications().filter(
      (a: MyApplication) =>
        a.can_respond || a.status === ApplicantStatus.OFFER_ACCEPTED,
    ),
  );
  /** Only one offer can be accepted; this is it, once they have. */
  protected readonly acceptedOffer = computed(
    () =>
      this.applications().find(
        (a: MyApplication) => a.status === ApplicantStatus.OFFER_ACCEPTED,
      ) ?? null,
  );
  protected readonly isComparing = signal(false);

  /** The application the Contact dialog is about. */
  protected readonly contacting = signal<MyApplication | null>(null);
  protected readonly isSendingContact = signal(false);
  protected readonly contactError = signal<string | null>(null);
  protected readonly contactMin = CONTACT_MIN_LENGTH;
  protected readonly contactMax = CONTACT_MAX_LENGTH;
  protected readonly contactControl = new FormControl('', {
    nonNullable: true,
  });
  private readonly contactText = toSignal(this.contactControl.valueChanges, {
    initialValue: '',
  });
  protected readonly contactLength = computed(
    () => this.contactText().trim().length,
  );
  protected readonly isContactTooShort = computed(
    () => this.contactLength() < CONTACT_MIN_LENGTH,
  );
  protected readonly myEmail = computed(() => this.auth.user()?.email ?? '');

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
        columns.some((c: ApplicantColumn) => inColumn(c, a.status)),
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
    return TAB_COLUMNS[this.tab()]
      .map((column: ApplicantColumn) => ({
        ...column,
        rows: matches.filter((a: MyApplication) => inColumn(column, a.status)),
      }))
      .filter((c: BoardColumn) => c.rows.length > 0 || !c.hideWhenEmpty);
  });

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.noticeTimer));
    autoRefresh(() => {
      if (!this.isLoading()) this.refresh();
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.fetch(() => this.isLoading.set(false));
  }

  /** Reloads the list without the loading state: after a 409, or a timed check. */
  private refresh(): void {
    this.fetch();
  }

  private fetch(done?: () => void): void {
    this.applicationsService
      .getMine()
      .pipe(
        finalize(() => done?.()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list: MyApplication[]) => {
          this.applications.set(list);
          this.updates.set(list);
          // Only the first load decides which cards are tagged.
          if (done) this.updatedIds.set(new Set(this.updates.changedIds()));
          this.updates.markSeen();
        },
        error: (err: unknown) => {
          // A failed background refresh keeps the list already showing.
          if (done) {
            this.loadError.set(
              apiErrorMessage(err, 'Could not load your applications.'),
            );
          }
        },
      });
  }

  /** Opens the confirm dialog for Accept or Decline. */
  protected ask(app: MyApplication, response: OfferResponse): void {
    if (!app.can_respond || this.isAnswering()) return;
    // The API refuses a second accepted offer too; this just says so sooner.
    if (response === OfferResponse.ACCEPTED && this.acceptedOffer()) return;
    this.pending.set({ app, response });
    this.answerError.set(null);
    this.isAnswerClosed.set(false);
    this.answerDialog()?.nativeElement.showModal();
  }

  /** Esc or Cancel; not while the answer is being sent. */
  protected cancel(event?: Event): void {
    if (this.isAnswering()) {
      event?.preventDefault();
      return;
    }
    this.answerDialog()?.nativeElement.close();
    this.pending.set(null);
  }

  protected confirm(): void {
    const pending = this.pending();
    if (!pending || this.isAnswering() || this.isAnswerClosed()) return;
    const { app, response } = pending;
    this.isAnswering.set(true);
    this.answerError.set(null);
    this.applicationsService
      .respondToOffer(app.id, response)
      .pipe(
        finalize(() => this.isAnswering.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (saved: MyApplication) => {
          this.applications.update((list: MyApplication[]) =>
            list.map((a: MyApplication) => (a.id === saved.id ? saved : a)),
          );
          // Their own answer isn't news to them.
          this.updates.set(this.applications());
          this.updates.markSeen();
          // Accepting declined their other open offers on the server.
          if (
            response === OfferResponse.ACCEPTED &&
            this.otherOpenOffers(saved).length
          ) {
            this.refresh();
          }
          this.answerDialog()?.nativeElement.close();
          this.pending.set(null);
          this.showNotice(
            response === OfferResponse.ACCEPTED
              ? `You accepted the offer for ${app.posting_title}. We emailed you what happens next.`
              : `You declined the offer for ${app.posting_title}. It's now under Closed.`,
          );
        },
        error: (err: unknown) => {
          const isGone =
            err instanceof HttpErrorResponse &&
            (err.status === HttpStatusCode.Conflict ||
              err.status === HttpStatusCode.NotFound);
          this.answerError.set(apiErrorMessage(err, ANSWER_FAILED_MESSAGE));
          // The offer changed underneath us: show where it stands now.
          if (isGone) {
            this.isAnswerClosed.set(true);
            this.refresh();
          }
        },
      });
  }

  /** Other offers still waiting, which accepting this one declines. */
  protected otherOpenOffers(app: MyApplication): MyApplication[] {
    return this.applications().filter(
      (a: MyApplication) => a.can_respond && a.id !== app.id,
    );
  }

  /** "Graphic, QA Tester". */
  protected titles(apps: MyApplication[]): string {
    return apps.map((a: MyApplication) => a.posting_title).join(', ');
  }

  protected openCompare(): void {
    this.isComparing.set(true);
    this.compareDialog()?.nativeElement.showModal();
  }

  protected closeCompare(): void {
    this.compareDialog()?.nativeElement.close();
    this.isComparing.set(false);
  }

  /** Accept or Decline from Compare: same confirm step as on the card. */
  protected askFromCompare(app: MyApplication, response: OfferResponse): void {
    this.closeCompare();
    this.ask(app, response);
  }

  /** Once they've accepted or declined an offer. */
  protected canContact(app: MyApplication): boolean {
    return (
      app.status === ApplicantStatus.OFFER_ACCEPTED ||
      app.status === ApplicantStatus.OFFER_DECLINED
    );
  }

  protected openContact(app: MyApplication): void {
    if (this.isSendingContact()) return;
    this.contacting.set(app);
    this.contactError.set(null);
    this.contactControl.setValue('');
    this.contactDialog()?.nativeElement.showModal();
  }

  /** Esc or Cancel; not while the message is being sent. */
  protected closeContact(event?: Event): void {
    if (this.isSendingContact()) {
      event?.preventDefault();
      return;
    }
    this.contactDialog()?.nativeElement.close();
    this.contacting.set(null);
  }

  protected sendContact(): void {
    const app = this.contacting();
    const message = this.contactControl.value.trim();
    if (!app || this.isSendingContact()) return;
    if (message.length < CONTACT_MIN_LENGTH) {
      this.contactError.set(`Write at least ${CONTACT_MIN_LENGTH} characters.`);
      return;
    }
    this.isSendingContact.set(true);
    this.contactError.set(null);
    this.applicationsService
      .contactTeam(app.id, message)
      .pipe(
        finalize(() => this.isSendingContact.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.contactDialog()?.nativeElement.close();
          this.contacting.set(null);
          this.showNotice(
            `Message sent to the hiring team for ${app.posting_title}. They'll reply by email.`,
          );
        },
        // Typed text stays, so nothing is lost when they try again.
        error: (err: unknown) =>
          this.contactError.set(apiErrorMessage(err, CONTACT_FAILED_MESSAGE)),
      });
  }

  /**
   * Adds the resume to an application whose upload never finished after
   * applying (the card says so).
   */
  protected addResume(app: MyApplication, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // So picking the same file again still fires.
    if (!file) return;
    const problem = resumeFileError(file);
    this.setResumeError(app.id, problem);
    if (problem) return;

    this.uploadingId.set(app.id);
    this.careers
      .uploadResume(app.id, file)
      .pipe(finalize(() => this.uploadingId.set(null)))
      .subscribe({
        next: () => {
          this.applications.update((list) =>
            list.map((a) => (a.id === app.id ? { ...a, has_resume: true } : a)),
          );
          this.showNotice(RESUME_ADDED_MESSAGE);
        },
        error: (err: unknown) =>
          this.setResumeError(
            app.id,
            apiErrorMessage(err, RESUME_FAILED_MESSAGE),
          ),
      });
  }

  private setResumeError(id: number, message: string | null): void {
    this.resumeErrors.update(({ [id]: _old, ...rest }) =>
      message ? { ...rest, [id]: message } : rest,
    );
  }

  private showNotice(message: string): void {
    clearTimeout(this.noticeTimer);
    this.notice.set(message);
    this.noticeTimer = setTimeout(() => this.notice.set(null), NOTICE_MS);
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
