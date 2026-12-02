import {
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { User } from '../../../core/auth/auth.models';
import { fullName, JobAssignmentWithUser } from '../../../core/job-assignments';

/** What Save in the dialog asks the page to change. */
export type AssignmentChanges = {
  /** User ids to assign. */
  add: number[];
  remove: JobAssignmentWithUser[];
};

/**
 * The recruiters assigned to one job posting (WBS 4.5.2.1). Everyone sees
 * who is assigned. Managers open a dialog to tick several recruiters at
 * once, or remove one with the × on their name. Saving is left to the page.
 */
@Component({
  selector: 'app-posting-assignments',
  templateUrl: './posting-assignments.html',
  styleUrl: './posting-assignments.scss',
})
export class PostingAssignments {
  /** Used in labels, e.g. "Remove Rey Cruz from QA Analyst". */
  readonly postingTitle = input.required<string>();
  readonly assignments = input<JobAssignmentWithUser[]>([]);
  /** Every recruiter account; only loaded for managers. */
  readonly recruiters = input<User[]>([]);
  readonly canManage = input(false);
  /** True while a change to this posting is saving. */
  readonly isBusy = input(false);
  readonly currentUserId = input<number | null>(null);

  readonly save = output<AssignmentChanges>();
  readonly unassign = output<JobAssignmentWithUser>();

  protected readonly isOpen = signal(false);
  /** The ticked recruiters' user ids while the dialog is open. */
  protected readonly checked = signal<ReadonlySet<number>>(new Set());

  private readonly dialog =
    viewChild<ElementRef<HTMLDialogElement>>('pickDialog');

  private readonly assignedIds = computed(
    () => new Set(this.assignments().map((a) => a.user_id)),
  );

  protected readonly changes = computed<AssignmentChanges>(() => {
    const checked = this.checked();
    return {
      add: [...checked].filter((id) => !this.assignedIds().has(id)),
      remove: this.assignments().filter((a) => !checked.has(a.user_id)),
    };
  });

  protected readonly hasChanges = computed(
    () => this.changes().add.length + this.changes().remove.length > 0,
  );

  protected readonly fullName = fullName;

  protected isYou(assignment: JobAssignmentWithUser): boolean {
    return assignment.user_id === this.currentUserId();
  }

  protected open(): void {
    this.checked.set(new Set(this.assignedIds()));
    this.isOpen.set(true);
    this.dialog()?.nativeElement.showModal();
  }

  protected close(): void {
    this.dialog()?.nativeElement.close();
    this.isOpen.set(false);
  }

  protected toggle(userId: number): void {
    this.checked.update((ids) => {
      const next = new Set(ids);
      if (!next.delete(userId)) next.add(userId);
      return next;
    });
  }

  protected submit(): void {
    if (this.isBusy() || !this.hasChanges()) return;
    this.save.emit(this.changes());
    this.close();
  }
}
