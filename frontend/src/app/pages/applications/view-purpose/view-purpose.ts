import { Component, computed, input } from '@angular/core';
import { ApplicationsView } from '../applications-view';

/** What each view is for, so List and Board don't look interchangeable. */
const PURPOSE: Record<ApplicationsView, { name: string; text: string }> = {
  [ApplicationsView.LIST]: {
    name: 'Review list',
    text: 'Read resumes and AI fit scores, rate applicants, and tick two or more from the same posting to compare them.',
  },
  [ApplicationsView.BOARD]: {
    name: 'Stage board',
    text: 'Move applicants through hiring stages by dragging a card or using its menu. Moves that email the applicant ask first.',
  },
};

/** One line under the filters saying what the current view is for. */
@Component({
  selector: 'app-view-purpose',
  template: `
    <p class="purpose" [class]="'purpose is-' + view()">
      <strong>{{ purpose().name }}:</strong> {{ purpose().text }}
    </p>
  `,
  styles: `
    .purpose {
      margin: 0;
      padding: 8px 12px;
      border-left: 3px solid var(--c);
      border-radius: var(--tf-radius-sm);
      background: var(--c-soft);
      color: var(--tf-ink-soft);
      font-size: 13px;

      strong {
        color: var(--c);
      }
    }

    .is-list {
      --c: var(--tf-accent);
      --c-soft: var(--tf-accent-soft);
    }

    .is-board {
      --c: var(--tf-amber);
      --c-soft: var(--tf-amber-soft);
    }
  `,
})
export class ViewPurpose {
  readonly view = input.required<ApplicationsView>();
  protected readonly purpose = computed(() => PURPOSE[this.view()]);
}
