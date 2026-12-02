import { DecimalPipe } from '@angular/common';
import { Component, input, model } from '@angular/core';
import { KanbanStage } from '../../../core/applications';
import { StageBar } from '../stage-chart';

/**
 * The stage colors, shared by the Pipeline by stage and By posting cards,
 * with how many candidates are in each stage. Pointing at (or focusing) a
 * stage highlights it in both cards.
 */
@Component({
  selector: 'app-stage-legend',
  imports: [DecimalPipe],
  templateUrl: './stage-legend.html',
  styleUrl: './stage-legend.scss',
})
export class StageLegend {
  readonly bars = input.required<StageBar[]>();
  /** The stage being pointed at; the cards dim the others. */
  readonly highlight = model<KanbanStage | null>(null);
}
