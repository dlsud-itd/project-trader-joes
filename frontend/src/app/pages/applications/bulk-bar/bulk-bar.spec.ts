import { ComponentFixture, TestBed } from '@angular/core/testing';
import { KanbanStage } from '../../../core/applications';
import { TEST_APPLICATIONS } from '../test-applications';
import { BulkBar } from './bulk-bar';

describe('BulkBar', () => {
  let fixture: ComponentFixture<BulkBar>;
  const el = () => fixture.nativeElement as HTMLElement;
  const pickStage = (stage: KanbanStage) => {
    const menu = el().querySelector<HTMLSelectElement>('.bar select')!;
    menu.value = stage;
    menu.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
  const confirmButton = () =>
    el().querySelector<HTMLButtonElement>(
      'dialog .tf-dialog--confirm__actions .tf-btn:last-child',
    )!;

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    fixture = TestBed.createComponent(BulkBar);
    fixture.componentRef.setInput('rows', TEST_APPLICATIONS.slice(0, 2));
    fixture.detectChanges();
  });

  it('offers no Offer or Declined: those go one at a time', () => {
    const options = [
      ...el().querySelectorAll<HTMLOptionElement>('.bar select option'),
    ]
      .filter((o) => o.value)
      .map((o) => o.value);
    expect(options).toEqual([
      KanbanStage.APPLIED,
      KanbanStage.SCREENING,
      KanbanStage.INTERVIEW,
      KanbanStage.REJECTED,
    ]);
  });

  it('asks why before rejecting, and sends the reason', () => {
    let moved: unknown = null;
    fixture.componentInstance.move.subscribe((m) => (moved = m));
    pickStage(KanbanStage.REJECTED);
    el().querySelector<HTMLButtonElement>('.bar .tf-btn--primary')!.click();
    fixture.detectChanges();

    expect(confirmButton().disabled).toBe(true);
    const reason = el().querySelector<HTMLSelectElement>(
      'app-reject-reason select',
    )!;
    reason.value = 'Position filled';
    reason.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    confirmButton().click();
    expect(moved).toEqual({
      stage: KanbanStage.REJECTED,
      reason: 'Position filled',
    });
  });

  it('needs no reason for other stages', () => {
    let moved: unknown = null;
    fixture.componentInstance.move.subscribe((m) => (moved = m));
    pickStage(KanbanStage.SCREENING);
    el().querySelector<HTMLButtonElement>('.bar .tf-btn--primary')!.click();
    fixture.detectChanges();
    expect(el().querySelector('app-reject-reason')).toBeNull();
    confirmButton().click();
    expect(moved).toEqual({ stage: KanbanStage.SCREENING, reason: null });
  });
});
