import { DatePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import {
  CLOSED_STAGES,
  KANBAN_STAGES,
  KanbanStage,
} from '../../../core/applications';
import {
  NO_DECLINE_MESSAGE,
  NO_HIRE_MESSAGE,
} from '../../applications/applications-board/applications-board';

/** The note under the tiles once an application is out of the pipeline. */
const CLOSED_NOTES: Partial<Record<KanbanStage, string>> = {
  [KanbanStage.DECLINED]:
    'The applicant declined the offer. It stays on record but is out of the pipeline.',
  [KanbanStage.REJECTED]:
    'This application was rejected. It stays on record but is out of the pipeline.',
};

/**
 * The pipeline as a row of tiles on the applicant profile. Stages already
 * passed are filled in; staff click a tile to move the applicant there.
 */
@Component({
  selector: 'app-stage-track',
  imports: [DatePipe],
  templateUrl: './stage-track.html',
  styleUrl: './stage-track.scss',
})
export class StageTrack {
  readonly stage = input.required<KanbanStage>();
  /** When the applicant accepted their offer; null until they do. */
  readonly offerAcceptedAt = input<string | null>(null);
  /** Managers and assigned recruiters; everyone else just sees the track. */
  readonly canMove = input(false);
  /** True while a move is saving. */
  readonly busy = input(false);
  /** Only managers move applicants to Offer. */
  readonly canOffer = input(true);

  protected readonly offerStage = KanbanStage.OFFER;
  protected readonly noOfferMessage =
    'Only a recruitment manager can make an offer. Use Recommend for offer instead.';
  /** Staff can mark Declined only for someone at Offer. */
  protected readonly declinedStage = KanbanStage.DECLINED;
  protected readonly noDeclineMessage = NO_DECLINE_MESSAGE;
  /** Managers can mark Hired for someone at Offer, and take them back out. */
  protected readonly hiredStage = KanbanStage.HIRED;
  protected readonly noHireMessage = NO_HIRE_MESSAGE;
  protected readonly hiredManagerOnly =
    'Only a recruitment manager can move a hired applicant.';

  readonly pick = output<KanbanStage>();

  protected readonly stages = KANBAN_STAGES;
  protected readonly isClosed = computed(() =>
    CLOSED_STAGES.includes(this.stage()),
  );
  protected readonly note = computed(() => CLOSED_NOTES[this.stage()] ?? null);

  /** Open stages up to the current one, while still in the pipeline. */
  protected isDone(stage: KanbanStage): boolean {
    return (
      !this.isClosed() &&
      !CLOSED_STAGES.includes(stage) &&
      KANBAN_STAGES.indexOf(stage) <= KANBAN_STAGES.indexOf(this.stage())
    );
  }
}
