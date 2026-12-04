import { Component, model } from '@angular/core';
import { REJECT_REASONS, RejectReason } from '../../core/applications';

/**
 * "Why are you rejecting them?" in the reject confirm dialogs. The team
 * sees it in the activity log and on the dashboard; the applicant never does.
 */
@Component({
  selector: 'app-reject-reason',
  template: `
    <label class="pick">
      <span>Reason <small>(only your team sees this)</small></span>
      <select #menu required (change)="reason.set(asReason(menu.value))">
        <option value="" disabled [selected]="!reason()">
          Choose a reason
        </option>
        @for (r of reasons; track r) {
          <option [value]="r" [selected]="r === reason()">{{ r }}</option>
        }
      </select>
    </label>
  `,
  styles: `
    .pick {
      display: grid;
      gap: 6px;
      margin: 4px 0 8px;
      font-size: 13px;
      font-weight: 600;
    }
    small {
      color: var(--tf-muted);
      font-weight: 400;
    }
    select {
      height: 40px;
      padding: 0 10px;
      border: 1px solid var(--tf-line);
      border-radius: var(--tf-radius-sm);
      background: var(--tf-surface);
      color: var(--tf-ink);
      font: inherit;
      font-weight: 400;
    }
  `,
})
export class RejectReasonPicker {
  readonly reason = model<RejectReason | null>(null);
  protected readonly reasons = REJECT_REASONS;

  protected asReason(value: string): RejectReason | null {
    return REJECT_REASONS.find((r) => r === value) ?? null;
  }
}
