import {
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  ApplicationRow,
  KanbanStage,
  RejectReason,
} from '../../../core/applications';
import { RejectReasonPicker } from '../../../shared/reject-reason';

/**
 * Stages a manager can move several applicants to. No Offer, Hired or Declined:
 * offers go out one at a time, after a recommendation is reviewed.
 */
export const BULK_STAGES: readonly KanbanStage[] = [
  KanbanStage.APPLIED,
  KanbanStage.SCREENING,
  KanbanStage.INTERVIEW,
  KanbanStage.REJECTED,
];

/** Moving to these emails every applicant moved. */
const EMAILED: readonly KanbanStage[] = [
  KanbanStage.INTERVIEW,
  KanbanStage.REJECTED,
];

/** Names listed in the confirm before "and N more". */
const NAMES_SHOWN = 5;

/**
 * The bar over the Stage board while a manager has cards ticked: pick a
 * stage, confirm (with who gets emailed), and move them all at once.
 */
@Component({
  selector: 'app-bulk-bar',
  imports: [RejectReasonPicker],
  templateUrl: './bulk-bar.html',
  styleUrl: './bulk-bar.scss',
})
export class BulkBar {
  private readonly dialog =
    viewChild<ElementRef<HTMLDialogElement>>('bulkDialog');

  /** The ticked applicants. */
  readonly rows = input.required<ApplicationRow[]>();
  readonly busy = input(false);
  readonly move = output<{ stage: KanbanStage; reason: RejectReason | null }>();
  /** Why they're rejected, when moving to Rejected. */
  protected readonly reason = signal<RejectReason | null>(null);
  readonly clear = output<void>();

  protected readonly stages = BULK_STAGES;
  protected readonly stage = signal<KanbanStage | null>(null);

  /** Already at the picked stage: nothing to do for them. */
  protected readonly already = computed(() =>
    this.rows().filter((r) => r.kanban_stage === this.stage()),
  );
  protected readonly toMove = computed(() =>
    this.rows().filter((r) => r.kanban_stage !== this.stage()),
  );
  protected readonly names = computed(() => {
    const list = this.toMove().map((r) => r.full_name);
    const shown = list.slice(0, NAMES_SHOWN).join(', ');
    const more = list.length - NAMES_SHOWN;
    return more > 0 ? `${shown}, and ${more} more` : shown;
  });
  protected readonly isEmailed = computed(() => {
    const s = this.stage();
    return s !== null && EMAILED.includes(s);
  });
  protected readonly isFinal = computed(
    () => this.stage() === KanbanStage.REJECTED,
  );
  protected readonly isInterview = computed(
    () => this.stage() === KanbanStage.INTERVIEW,
  );

  protected pick(value: string): void {
    this.stage.set(BULK_STAGES.find((s) => s === value) ?? null);
  }

  protected ask(): void {
    if (!this.stage() || !this.toMove().length || this.busy()) return;
    this.reason.set(null);
    this.dialog()?.nativeElement.showModal();
  }

  protected cancel(): void {
    this.dialog()?.nativeElement.close();
  }

  protected confirm(): void {
    const stage = this.stage();
    this.dialog()?.nativeElement.close();
    if (stage) this.move.emit({ stage, reason: this.reason() });
  }
}
