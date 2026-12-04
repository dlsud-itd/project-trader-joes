import {
  CdkDrag,
  CdkDragDrop,
  CdkDropList,
  CdkDropListGroup,
} from '@angular/cdk/drag-drop';
import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { concat, map, of, Subject, switchMap, timer } from 'rxjs';
import { AppPath } from '../../../core/app-paths';
import {
  ApplicationRow,
  KANBAN_STAGES,
  KanbanStage,
  MoveConfirm,
  moveConfirm,
  RejectReason,
  staffName,
  unansweredOffer,
  waitingDays,
} from '../../../core/applications';
import { RejectReasonPicker } from '../../../shared/reject-reason';
import {
  INTERVIEW_MODE_LABELS,
  interviewWhen,
  ScheduleInterviewResponse,
} from '../../../core/interviews';
import { FitScoreBadge } from '../../../shared/fit-score-badge';
import { InterviewDialog } from '../../../shared/interview-dialog';
import { BulkBar } from '../bulk-bar';
import { NoteCount } from '../../../shared/note-count';
import { RatingAverageBadge } from '../../../shared/rating-average';
import { initials } from '../initials';

/** Applied date on each card, e.g. "Nov 6". */
const CARD_DATE_FORMAT = 'MMM d';

/** Moving an applicant to these stages emails them (see the backend). */
export const NOTIFIED_STAGES: readonly KanbanStage[] = [
  KanbanStage.INTERVIEW,
  KanbanStage.OFFER,
  KanbanStage.REJECTED,
];

/** Why staff can't move someone to Declined (only from Offer). */
export const NO_DECLINE_MESSAGE =
  'Only an applicant at Offer can be marked Declined. Use Rejected instead.';

/** Why staff can't move someone to Hired (managers, only from Offer). */
export const NO_HIRE_MESSAGE =
  'Applicants move here when they accept their offer. A recruitment manager can mark someone at Offer as hired.';

/** Moving to Interview from these stages opens the scheduler. */
const SCHEDULE_FROM: readonly KanbanStage[] = [
  KanbanStage.APPLIED,
  KanbanStage.SCREENING,
];

/** How long the "will be emailed" notice stays up. */
export const NOTICE_MS = 4_000;

/** The notice shown after moving an applicant to a notified stage. */
export const emailNotice = ({ row, stage }: StageMove): string =>
  `${row.full_name} will be emailed about the move to ${stage}.`;

/** A request to move one applicant to another stage. */
export type StageMove = {
  row: ApplicationRow;
  stage: KanbanStage;
  /** Why, for a move to Rejected. */
  reason?: RejectReason | null;
};

type BoardColumn = {
  stage: KanbanStage;
  rows: ApplicationRow[];
};

/**
 * Board view of the Applications page (WBS 4.4.2, 4.4.3): one column per
 * pipeline stage. Managers drag a card to another column, or pick the stage
 * from the card's menu, to move the applicant. Saving is left to the page.
 */
@Component({
  selector: 'app-applications-board',
  imports: [
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
    DatePipe,
    FitScoreBadge,
    BulkBar,
    InterviewDialog,
    NoteCount,
    RatingAverageBadge,
    RejectReasonPicker,
    RouterLink,
  ],
  templateUrl: './applications-board.html',
  styleUrl: './applications-board.scss',
})
export class ApplicationsBoard {
  /** Applicants to show, already filtered and sorted by the page. */
  readonly rows = input.required<ApplicationRow[]>();
  /** False for recruiters, who can only view the board. */
  readonly canMove = input(false);
  /** Only managers move applicants to Offer; recruiters see it greyed out. */
  readonly canOffer = input(true);

  protected readonly offerStage = KanbanStage.OFFER;
  protected readonly noOfferMessage =
    'Only a recruitment manager can make an offer. Open the applicant to recommend one.';
  /**
   * Declined is the applicant's answer to an offer. Staff can record it for
   * someone at Offer (told by phone or email); everyone else is Rejected.
   */
  protected readonly declinedStage = KanbanStage.DECLINED;
  protected readonly noDeclineMessage = NO_DECLINE_MESSAGE;
  /**
   * Hired is the applicant accepting. A manager can record it for someone
   * at Offer, and only a manager can take someone back out of Hired.
   */
  protected readonly hiredStage = KanbanStage.HIRED;
  protected readonly noHireMessage = NO_HIRE_MESSAGE;
  /** Recruiters can't drag a hired applicant anywhere. */
  private readonly canLeave = (drag: CdkDrag<ApplicationRow>) =>
    drag.data.kanban_stage !== KanbanStage.HIRED || this.canOffer();
  /** Lets the Offer column refuse drops from recruiters. */
  protected readonly canEnterOffer = () => this.canOffer();
  protected readonly canEnterAny = (drag: CdkDrag<ApplicationRow>) =>
    this.canLeave(drag);
  /** Only cards from the Offer column can be dropped into Declined. */
  protected readonly canEnterDeclined = (drag: CdkDrag<ApplicationRow>) =>
    drag.data.kanban_stage === KanbanStage.OFFER;
  /** Only a manager, and only cards from the Offer column. */
  protected readonly canEnterHired = (drag: CdkDrag<ApplicationRow>) =>
    this.canOffer() && drag.data.kanban_stage === KanbanStage.OFFER;
  /** Applicants whose stage change is still saving. */
  readonly moving = input<ReadonlySet<number>>(new Set());

  readonly move = output<StageMove>();
  /** Managers tick cards and move them together. */
  readonly canBulk = input(false);
  /** True while a bulk move is saving. */
  readonly bulkBusy = input(false);
  readonly bulkMove = output<{
    rows: ApplicationRow[];
    stage: KanbanStage;
    reason: RejectReason | null;
  }>();
  protected readonly rejectedStage = KanbanStage.REJECTED;
  /** Why, while the reject confirm is open. */
  protected readonly reason = signal<RejectReason | null>(null);

  /** Ticked cards, by application id. */
  protected readonly selected = signal<ReadonlySet<number>>(new Set());
  /** The ticked rows that are still on the board (filters can hide some). */
  protected readonly selectedRows = computed(() =>
    this.rows().filter((r: ApplicationRow) => this.selected().has(r.id)),
  );
  /** An interview was booked from the board; the API already moved them. */
  readonly scheduled = output<{
    row: ApplicationRow;
    result: ScheduleInterviewResponse;
  }>();

  /** Who the interview dialog is for, while it's open. */
  protected readonly interviewFor = signal<{
    row: ApplicationRow;
    menu?: HTMLSelectElement;
  } | null>(null);
  private readonly interviewDialog = viewChild(InterviewDialog);
  /** "Move without a time" only makes sense while moving the card. */
  protected readonly canSkipTime = signal(true);
  protected readonly interviewWhen = interviewWhen;
  protected readonly waitingDays = waitingDays;
  protected readonly unansweredOffer = unansweredOffer;
  protected readonly staffName = staffName;
  protected readonly modeLabels = INTERVIEW_MODE_LABELS;
  protected readonly interviewStage = KanbanStage.INTERVIEW;

  /** A move waiting in the "are you sure" dialog. */
  protected readonly pending = signal<
    (StageMove & { confirm: MoveConfirm; menu?: HTMLSelectElement }) | null
  >(null);
  private readonly confirmDialog =
    viewChild<ElementRef<HTMLDialogElement>>('confirmDialog');

  /** "Will be emailed" notice; a newer move replaces the one showing. */
  protected readonly notice = signal<string | null>(null);
  private readonly notices = new Subject<string>();

  constructor() {
    this.notices
      .pipe(
        switchMap((message: string) =>
          concat(of(message), timer(NOTICE_MS).pipe(map(() => null))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((message: string | null) => this.notice.set(message));
  }

  protected readonly stages = KANBAN_STAGES;
  protected readonly initials = initials;
  protected readonly profilePath = AppPath.APPLICATIONS;
  protected readonly dateFormat = CARD_DATE_FORMAT;

  protected readonly columns = computed<BoardColumn[]>(() =>
    KANBAN_STAGES.map((stage: KanbanStage) => ({
      stage,
      rows: this.rows().filter(
        (row: ApplicationRow) => row.kanban_stage === stage,
      ),
    })),
  );

  /** Column by column, top to bottom: Previous / Next on the profile. */
  protected readonly order = computed(() =>
    this.columns().flatMap((column: BoardColumn) =>
      column.rows.map((row: ApplicationRow) => row.id),
    ),
  );

  protected isSelected(id: number): boolean {
    return this.selected().has(id);
  }

  protected toggleSelect(id: number): void {
    this.selected.update((ids: ReadonlySet<number>) => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected clearSelection(): void {
    this.selected.set(new Set());
  }

  protected moveSelected({
    stage,
    reason,
  }: {
    stage: KanbanStage;
    reason: RejectReason | null;
  }): void {
    const rows = this.selectedRows().filter(
      (r: ApplicationRow) => r.kanban_stage !== stage,
    );
    if (!rows.length) return;
    this.bulkMove.emit({ rows, stage, reason });
    this.clearSelection();
  }

  protected isMoving(id: number): boolean {
    return this.moving().has(id);
  }

  protected drop(
    event: CdkDragDrop<KanbanStage, KanbanStage, ApplicationRow>,
  ): void {
    // Dropped back in its own column: the order there comes from the sort.
    if (event.previousContainer === event.container) return;
    this.moveTo(event.item.data, event.container.data);
  }

  /** The card's stage menu gives the option's text value back. */
  protected pickStage(row: ApplicationRow, menu: HTMLSelectElement): void {
    const stage = KANBAN_STAGES.find((s: KanbanStage) => s === menu.value);
    if (stage) this.moveTo(row, stage, menu);
  }

  /**
   * Moves that email the applicant, or undo an accepted offer, ask first.
   * The card only moves once confirmed.
   */
  private moveTo(
    row: ApplicationRow,
    stage: KanbanStage,
    menu?: HTMLSelectElement,
  ): void {
    if (row.kanban_stage === stage) return;
    // Into Interview from earlier stages: pick the time while moving.
    if (
      stage === KanbanStage.INTERVIEW &&
      SCHEDULE_FROM.includes(row.kanban_stage)
    ) {
      this.interviewFor.set({ row, menu });
      this.canSkipTime.set(true);
      this.interviewDialog()?.open();
      return;
    }
    const confirm = moveConfirm(row, stage);
    if (!confirm) {
      this.emitMove({ row, stage });
      return;
    }
    this.reason.set(null);
    this.pending.set({ row, stage, confirm, menu });
    this.confirmDialog()?.nativeElement.showModal();
  }

  protected confirmMove(): void {
    const pending = this.pending();
    this.closeConfirm();
    if (pending) {
      this.emitMove({
        row: pending.row,
        stage: pending.stage,
        ...(pending.stage === KanbanStage.REJECTED
          ? { reason: this.reason() }
          : {}),
      });
    }
  }

  /** Cancel, Esc, or the backdrop: nothing moves, and the menu resets. */
  protected cancelMove(): void {
    const pending = this.pending();
    if (pending?.menu) pending.menu.value = pending.row.kanban_stage;
    this.closeConfirm();
  }

  /** "Schedule" on a card already at Interview with no time yet. */
  protected scheduleFor(row: ApplicationRow): void {
    this.interviewFor.set({ row });
    this.canSkipTime.set(false);
    this.interviewDialog()?.open();
  }

  protected interviewScheduled(result: ScheduleInterviewResponse): void {
    const pending = this.interviewFor();
    this.interviewFor.set(null);
    if (!pending) return;
    this.scheduled.emit({ row: pending.row, result });
    this.notices.next(
      `${pending.row.full_name} will be emailed the interview details.`,
    );
  }

  /** "Move without a time": the plain move, with its usual email. */
  protected interviewSkipped(): void {
    const pending = this.interviewFor();
    this.interviewFor.set(null);
    if (pending) {
      this.emitMove({ row: pending.row, stage: KanbanStage.INTERVIEW });
    }
  }

  /** Closed without saving: nothing moves, and the menu resets. */
  protected interviewClosed(): void {
    const pending = this.interviewFor();
    if (pending?.menu) pending.menu.value = pending.row.kanban_stage;
    this.interviewFor.set(null);
  }

  private closeConfirm(): void {
    this.confirmDialog()?.nativeElement.close();
    this.pending.set(null);
  }

  private emitMove(move: StageMove): void {
    this.move.emit(move);
    if (NOTIFIED_STAGES.includes(move.stage)) {
      this.notices.next(emailNotice(move));
    }
  }
}
