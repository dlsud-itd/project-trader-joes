import { Component, computed, output, signal, viewChild } from '@angular/core';
import { ApplicationRow } from '../../../core/applications';
import { ScheduleInterviewResponse } from '../../../core/interviews';
import { InterviewDialog } from '../../../shared/interview-dialog';

/** How the walkthrough ended. */
export type ScheduleQueueResult = { scheduled: number; left: number };

/**
 * After a bulk move to Interview: opens the scheduler for each applicant
 * in turn ("1 of 3"). Save books them and goes to the next, Skip leaves
 * them without a time, Stop ends it. Anyone left keeps the Schedule
 * button on their card.
 */
@Component({
  selector: 'app-schedule-queue',
  imports: [InterviewDialog],
  template: `
    <app-interview-dialog
      [applicationId]="current()?.id ?? 0"
      [applicantName]="current()?.full_name ?? ''"
      [canSkip]="true"
      [step]="queue().length > 1 ? step() : null"
      skipLabel="Skip for now"
      cancelLabel="Stop"
      (scheduled)="onScheduled($event)"
      (skipped)="next()"
      (closed)="finish()"
    />
  `,
})
export class ScheduleQueue {
  /** One applicant was booked; the page updates their card. */
  readonly scheduled = output<{
    row: ApplicationRow;
    result: ScheduleInterviewResponse;
  }>();
  readonly done = output<ScheduleQueueResult>();

  protected readonly queue = signal<ApplicationRow[]>([]);
  protected readonly index = signal(0);
  protected readonly current = computed(
    () => this.queue()[this.index()] ?? null,
  );
  protected readonly step = computed(
    () => `${this.index() + 1} of ${this.queue().length}`,
  );
  private readonly dialog = viewChild(InterviewDialog);
  private booked = 0;

  /** Starts with the first applicant; does nothing for an empty list. */
  start(rows: ApplicationRow[]): void {
    if (!rows.length) return;
    this.queue.set(rows);
    this.index.set(0);
    this.booked = 0;
    this.dialog()?.open();
  }

  protected onScheduled(result: ScheduleInterviewResponse): void {
    const row = this.current();
    if (row) {
      this.booked++;
      this.scheduled.emit({ row, result });
    }
    this.next();
  }

  protected next(): void {
    if (this.index() + 1 < this.queue().length) {
      this.index.update((i: number) => i + 1);
      this.dialog()?.open();
    } else {
      this.finish();
    }
  }

  protected finish(): void {
    const total = this.queue().length;
    if (!total) return;
    this.queue.set([]);
    this.done.emit({ scheduled: this.booked, left: total - this.booked });
  }
}
