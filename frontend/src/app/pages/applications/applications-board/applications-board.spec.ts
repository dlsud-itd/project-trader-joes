import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { DebugElement } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import {
  ApplicationRow,
  KanbanStage,
  OfferResponse,
} from '../../../core/applications';
import { InterviewMode } from '../../../core/interviews';
import { TEST_APPLICATIONS } from '../test-applications';
import {
  ApplicationsBoard,
  emailNotice,
  NOTICE_MS,
  NOTIFIED_STAGES,
  StageMove,
} from './applications-board';

type StageDrop = CdkDragDrop<KanbanStage, KanbanStage, ApplicationRow>;

const byName = (name: string): ApplicationRow =>
  TEST_APPLICATIONS.find(
    (r: ApplicationRow) => r.full_name === name,
  ) as ApplicationRow;

const textOf = (node: Element | null): string | undefined =>
  node?.textContent?.trim();

describe('ApplicationsBoard', () => {
  let fixture: ComponentFixture<ApplicationsBoard>;
  let moves: StageMove[] = [];

  const el = () => fixture.nativeElement as HTMLElement;
  /** Presses the confirm dialog's main button, picking a reason if asked. */
  const confirmMove = () => {
    fixture.detectChanges();
    const reason = el().querySelector<HTMLSelectElement>(
      'dialog app-reject-reason select',
    );
    if (reason) {
      reason.value = 'Position filled';
      reason.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }
    el()
      .querySelector<HTMLButtonElement>(
        'dialog .tf-btn--primary, dialog .tf-btn--danger',
      )!
      .click();
    fixture.detectChanges();
  };
  const dialogText = () =>
    (el().querySelector('dialog')?.textContent ?? '').replace(/\s+/g, ' ');

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });
  const columns = (): Element[] => Array.from(el().querySelectorAll('.column'));
  const column = (stage: KanbanStage): HTMLElement =>
    columns().find(
      (c: Element) =>
        textOf(c.querySelector('.column__head .tf-stage')) === stage,
    ) as HTMLElement;
  const namesIn = (stage: KanbanStage): (string | undefined)[] =>
    Array.from(column(stage).querySelectorAll('.card__name')).map(textOf);
  const moveSelect = (name: string): HTMLSelectElement =>
    el().querySelector<HTMLSelectElement>(
      `.card__move[aria-label="Stage for ${name}"]`,
    ) as HTMLSelectElement;
  const dropLists = (): CdkDropList<KanbanStage>[] =>
    fixture.debugElement
      .queryAll(By.directive(CdkDropList))
      .map((d: DebugElement) => d.injector.get(CdkDropList<KanbanStage>));

  /** Fires the drop list's event, as the CDK does when a card is let go. */
  const drop = (
    row: ApplicationRow,
    from: KanbanStage,
    to: KanbanStage,
  ): void => {
    const lists = dropLists();
    const listFor = (stage: KanbanStage) =>
      lists.find((l: CdkDropList<KanbanStage>) => l.data === stage);
    const target = listFor(to) as CdkDropList<KanbanStage>;
    target.dropped.emit({
      item: { data: row },
      container: target,
      previousContainer: listFor(from),
    } as unknown as StageDrop);
  };

  function render(
    canMove: boolean,
    rows: ApplicationRow[] = TEST_APPLICATIONS,
  ): void {
    TestBed.configureTestingModule({
      imports: [ApplicationsBoard],
      providers: [provideRouter([])],
    });
    fixture = TestBed.createComponent(ApplicationsBoard);
    fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('canMove', canMove);
    moves = [];
    fixture.componentInstance.move.subscribe((m: StageMove) => moves.push(m));
    fixture.detectChanges();
  }

  it('shows one column per stage, in pipeline order, with counts', () => {
    render(true);
    const heads = columns().map((c: Element) => [
      textOf(c.querySelector('.column__head .tf-stage')),
      textOf(c.querySelector('.column__count')),
    ]);
    expect(heads).toEqual([
      ['Applied', '3'],
      ['Screening', '3'],
      ['Interview', '1'],
      ['Offer', '0'],
      ['Hired', '0'],
      ['Rejected', '1'],
      ['Declined', '0'],
    ]);
  });

  it('puts each applicant in the column of their stage', () => {
    render(true);
    expect(namesIn(KanbanStage.INTERVIEW)).toEqual(['Aisha Rahman']);
    expect(namesIn(KanbanStage.REJECTED)).toEqual(['Daniel Okafor']);
    expect(column(KanbanStage.OFFER).textContent).toContain('No applicants');
  });

  it('keeps the order it is given inside each column', () => {
    const reversed = [...TEST_APPLICATIONS].reverse();
    render(true, reversed);
    const applied = reversed
      .filter((r: ApplicationRow) => r.kanban_stage === KanbanStage.APPLIED)
      .map((r: ApplicationRow) => r.full_name);
    expect(namesIn(KanbanStage.APPLIED)).toEqual(applied);
  });

  it('links each card to the applicant profile', () => {
    render(true);
    const aisha = byName('Aisha Rahman');
    const link = Array.from(
      el().querySelectorAll<HTMLAnchorElement>('.card__name'),
    ).find((a: HTMLAnchorElement) => a.textContent?.includes('Aisha Rahman'));
    expect(link?.getAttribute('href')).toBe(`/applications/${aisha.id}`);
  });

  it('asks to move a card dropped in another column', () => {
    render(true);
    const aisha = byName('Aisha Rahman');
    drop(aisha, KanbanStage.INTERVIEW, KanbanStage.OFFER);
    fixture.detectChanges();
    // Offer emails the applicant, so it waits for a yes.
    expect(moves).toEqual([]);
    expect(dialogText()).toContain('Make Aisha Rahman an offer?');
    confirmMove();
    expect(moves).toEqual([{ row: aisha, stage: KanbanStage.OFFER }]);
  });

  it('moves nothing and resets the menu when the confirm is cancelled', () => {
    render(true);
    const select = moveSelect('Jonah Reyes');
    const before = select.value;
    select.value = KanbanStage.REJECTED;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(dialogText()).toContain('Reject Jonah Reyes?');
    expect(el().querySelector('dialog .tf-btn--danger')).not.toBeNull();

    Array.from(el().querySelectorAll<HTMLButtonElement>('dialog button'))
      .find((b) => b.textContent?.trim() === 'Cancel')!
      .click();
    fixture.detectChanges();
    expect(moves).toEqual([]);
    expect(select.value).toBe(before);
  });

  it('warns before undoing an accepted offer', () => {
    render(true);
    const aisha = byName('Aisha Rahman');
    const accepted = {
      ...aisha,
      kanban_stage: KanbanStage.HIRED,
      offer_response: OfferResponse.ACCEPTED,
      offer_responded_at: '2026-12-03T06:00:00Z',
    };
    fixture.componentRef.setInput(
      'rows',
      TEST_APPLICATIONS.map((r) => (r.id === aisha.id ? accepted : r)),
    );
    fixture.detectChanges();
    drop(accepted, KanbanStage.HIRED, KanbanStage.SCREENING);
    fixture.detectChanges();
    expect(moves).toEqual([]);
    expect(dialogText()).toContain('already accepted this offer');
    confirmMove();
    expect(moves).toEqual([{ row: accepted, stage: KanbanStage.SCREENING }]);
  });

  it('ignores a card dropped back in its own column', () => {
    render(true);
    const aisha = byName('Aisha Rahman');
    drop(aisha, KanbanStage.INTERVIEW, KanbanStage.INTERVIEW);
    expect(moves).toEqual([]);
  });

  it('moves a card from its stage menu (keyboard alternative)', () => {
    render(true);
    const select = moveSelect('Daniel Okafor');
    expect(select.value).toBe(KanbanStage.REJECTED);

    select.value = KanbanStage.SCREENING;
    select.dispatchEvent(new Event('change'));
    expect(moves).toEqual([
      { row: byName('Daniel Okafor'), stage: KanbanStage.SCREENING },
    ]);
  });

  it('is read-only when the user cannot move applicants', () => {
    render(false);
    expect(el().querySelectorAll('.card__move').length).toBe(0);
    expect(dropLists().every((l: CdkDropList<KanbanStage>) => l.disabled)).toBe(
      true,
    );
    expect(el().querySelector('.card.cdk-drag-disabled')).not.toBeNull();
  });

  it('marks only applicants at Offer as Declined', () => {
    render(true);
    const declined = moveSelect(
      'Daniel Okafor',
    ).querySelector<HTMLOptionElement>(
      `option[value="${KanbanStage.DECLINED}"]`,
    );
    expect(declined?.disabled).toBe(true);
    const list = dropLists().find(
      (l: CdkDropList<KanbanStage>) => l.data === KanbanStage.DECLINED,
    );
    const dragOf = (row: ApplicationRow) =>
      ({ data: row }) as CdkDrag<ApplicationRow>;
    const daniel = byName('Daniel Okafor');
    expect(list?.enterPredicate(dragOf(daniel), null!)).toBe(false);
    const atOffer = { ...daniel, kanban_stage: KanbanStage.OFFER };
    expect(list?.enterPredicate(dragOf(atOffer), null!)).toBe(true);
  });

  it('lets only managers mark applicants at Offer as Hired', () => {
    render(true);
    const hired = moveSelect('Daniel Okafor').querySelector<HTMLOptionElement>(
      `option[value="${KanbanStage.HIRED}"]`,
    );
    expect(hired?.disabled).toBe(true);
    const list = dropLists().find(
      (l: CdkDropList<KanbanStage>) => l.data === KanbanStage.HIRED,
    );
    const dragOf = (row: ApplicationRow) =>
      ({ data: row }) as CdkDrag<ApplicationRow>;
    const daniel = byName('Daniel Okafor');
    const atOffer = { ...daniel, kanban_stage: KanbanStage.OFFER };
    expect(list?.enterPredicate(dragOf(daniel), null!)).toBe(false);
    expect(list?.enterPredicate(dragOf(atOffer), null!)).toBe(true);

    // Recruiters can't hire, or move a hired applicant anywhere else.
    fixture.componentRef.setInput('canOffer', false);
    fixture.detectChanges();
    expect(list?.enterPredicate(dragOf(atOffer), null!)).toBe(false);
    const screening = dropLists().find(
      (l: CdkDropList<KanbanStage>) => l.data === KanbanStage.SCREENING,
    );
    const atHired = { ...daniel, kanban_stage: KanbanStage.HIRED };
    expect(screening?.enterPredicate(dragOf(atHired), null!)).toBe(false);
    expect(screening?.enterPredicate(dragOf(daniel), null!)).toBe(true);
  });

  it('asks before recording an acceptance', () => {
    render(true);
    const aisha = byName('Aisha Rahman');
    const offered = {
      ...aisha,
      kanban_stage: KanbanStage.OFFER,
      offer_response: null,
    };
    fixture.componentRef.setInput(
      'rows',
      TEST_APPLICATIONS.map((r) => (r.id === aisha.id ? offered : r)),
    );
    fixture.detectChanges();
    drop(offered, KanbanStage.OFFER, KanbanStage.HIRED);
    fixture.detectChanges();
    expect(moves).toEqual([]);
    expect(dialogText()).toContain('accepted');
    confirmMove();
    expect(moves).toEqual([{ row: offered, stage: KanbanStage.HIRED }]);
  });

  it('asks before recording a decline, and shows unanswered offers', () => {
    render(true);
    const aisha = byName('Aisha Rahman');
    const offered = {
      ...aisha,
      kanban_stage: KanbanStage.OFFER,
      offer_response: null,
      stage_since: new Date(Date.now() - 3 * 86_400_000).toISOString(),
    };
    fixture.componentRef.setInput(
      'rows',
      TEST_APPLICATIONS.map((r) => (r.id === aisha.id ? offered : r)),
    );
    fixture.detectChanges();
    expect(el().querySelector('.tf-offer-wait')?.textContent).toContain(
      'Waiting for their answer · 3 days',
    );

    drop(offered, KanbanStage.OFFER, KanbanStage.DECLINED);
    fixture.detectChanges();
    expect(moves).toEqual([]);
    expect(dialogText()).toContain('declined');
    confirmMove();
    expect(moves).toEqual([{ row: offered, stage: KanbanStage.DECLINED }]);
  });

  it('opens the interview scheduler when moving to Interview', () => {
    render(true);
    const select = moveSelect('Jonah Reyes');
    const before = select.value;
    select.value = KanbanStage.INTERVIEW;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const dialog = el().querySelector('#interview-title')?.closest('dialog');
    expect(dialog?.open).toBe(true);
    expect(dialog?.textContent).toContain('Move without a time');
    expect(moves).toEqual([]);

    // Closing it moves nothing and puts the menu back.
    Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.trim() === 'Cancel')!
      .click();
    fixture.detectChanges();
    expect(moves).toEqual([]);
    expect(select.value).toBe(before);
  });

  it('can move to Interview without a time', () => {
    render(true);
    const select = moveSelect('Jonah Reyes');
    select.value = KanbanStage.INTERVIEW;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    Array.from(el().querySelectorAll<HTMLButtonElement>('dialog button'))
      .find((b) => b.textContent?.trim() === 'Move without a time')!
      .click();
    expect(moves).toEqual([
      { row: byName('Jonah Reyes'), stage: KanbanStage.INTERVIEW },
    ]);
  });

  it('says whether an Interview card has a time yet', () => {
    const aisha = byName('Aisha Rahman');
    const scheduled = {
      ...aisha,
      next_interview: {
        id: 1,
        scheduled_at: '2026-12-09T06:00:00.000Z',
        duration_minutes: 60,
        mode: InterviewMode.ONLINE,
        location: null,
        meeting_url: 'https://meet.google.com/x',
        notes: null,
      },
    };
    render(true, [scheduled]);
    const set = column(KanbanStage.INTERVIEW).querySelector('.is-set');
    expect(set?.querySelector('.card__interview-when')?.textContent).toContain(
      'Wed, Dec 9 · 2:00 PM',
    );
    expect(set?.querySelector('.card__interview-how')?.textContent).toContain(
      'Online',
    );

    fixture.componentRef.setInput('rows', [aisha]);
    fixture.detectChanges();
    const col = column(KanbanStage.INTERVIEW);
    expect(col.textContent).toContain('No interview time yet');
    Array.from(col.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.trim() === 'Schedule')!
      .click();
    fixture.detectChanges();
    const dialog = el().querySelector('#interview-title')?.closest('dialog');
    expect(dialog?.open).toBe(true);
    // Already at Interview: nothing to "move without a time".
    expect(dialog?.textContent).not.toContain('Move without a time');
  });

  describe('bulk move (managers)', () => {
    const pick = (name: string) =>
      el().querySelector<HTMLInputElement>(
        `input[aria-label="Select ${name}"]`,
      );

    it('has no checkboxes unless bulk moves are allowed', () => {
      render(true);
      expect(pick('Jonah Reyes')).toBeNull();
    });

    it('moves the ticked applicants after a confirm that names them', () => {
      render(true);
      fixture.componentRef.setInput('canBulk', true);
      fixture.detectChanges();
      let bulk: { rows: ApplicationRow[]; stage: KanbanStage } | undefined;
      fixture.componentInstance.bulkMove.subscribe((b) => (bulk = b));

      pick('Jonah Reyes')!.click();
      pick('Daniel Okafor')!.click();
      fixture.detectChanges();
      expect(el().querySelector('app-bulk-bar')?.textContent).toContain(
        '2 selected',
      );

      const menu = el().querySelector<HTMLSelectElement>(
        'app-bulk-bar select',
      )!;
      menu.value = KanbanStage.SCREENING;
      menu.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      Array.from(
        el().querySelectorAll<HTMLButtonElement>('app-bulk-bar .bar button'),
      )
        .find((b) => b.textContent?.trim().startsWith('Move'))!
        .click();
      fixture.detectChanges();
      const dialog = el().querySelector('#bulk-title')!.closest('dialog')!;
      expect(dialog.open).toBe(true);
      expect(dialog.textContent).toContain('Jonah Reyes');
      // Screening emails nobody, so no warning.
      expect(dialog.textContent).not.toContain('will be emailed');

      dialog.querySelector<HTMLButtonElement>('.tf-btn--primary')!.click();
      fixture.detectChanges();
      expect(bulk?.stage).toBe(KanbanStage.SCREENING);
      expect(bulk?.rows.map((r) => r.full_name).sort()).toEqual([
        'Daniel Okafor',
        'Jonah Reyes',
      ]);
      // The selection clears once the move is sent.
      expect(el().querySelector('app-bulk-bar')).toBeNull();
    });

    it('warns when the move emails everyone, in red for Rejected', () => {
      render(true);
      fixture.componentRef.setInput('canBulk', true);
      fixture.detectChanges();
      pick('Jonah Reyes')!.click();
      fixture.detectChanges();
      const menu = el().querySelector<HTMLSelectElement>(
        'app-bulk-bar select',
      )!;
      menu.value = KanbanStage.REJECTED;
      menu.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      Array.from(
        el().querySelectorAll<HTMLButtonElement>('app-bulk-bar .bar button'),
      )
        .find((b) => b.textContent?.trim().startsWith('Move'))!
        .click();
      fixture.detectChanges();
      const dialog = el().querySelector('#bulk-title')!.closest('dialog')!;
      expect(dialog.textContent).toContain('will be emailed');
      expect(dialog.querySelector('.tf-btn--danger')?.textContent).toContain(
        'Move 1 and email',
      );
      // Declined is never offered.
      expect(menu.textContent).not.toContain('Declined');
    });
  });

  it('locks a card while its move is saving', () => {
    render(true);
    const aisha = byName('Aisha Rahman');
    fixture.componentRef.setInput('moving', new Set([aisha.id]));
    fixture.detectChanges();

    expect(moveSelect('Aisha Rahman').disabled).toBe(true);
    expect(
      column(KanbanStage.INTERVIEW).querySelector('.card.is-moving'),
    ).not.toBeNull();
  });

  describe('email notice', () => {
    const noticeText = (): string | undefined =>
      textOf(el().querySelector('.tf-float-notice'));

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('says the applicant will be emailed, then goes away', () => {
      render(true);
      const aisha = byName('Aisha Rahman');
      drop(aisha, KanbanStage.INTERVIEW, KanbanStage.OFFER);
      confirmMove();

      expect(noticeText()).toBe(
        emailNotice({ row: aisha, stage: KanbanStage.OFFER }),
      );

      vi.advanceTimersByTime(NOTICE_MS);
      fixture.detectChanges();
      expect(noticeText()).toBe('');
    });

    it('shows for each emailed stage, including from the menu', () => {
      render(true);
      // Interview opens the scheduler instead; tested on its own.
      for (const stage of NOTIFIED_STAGES.filter(
        (s) => s !== KanbanStage.INTERVIEW,
      )) {
        const select = moveSelect('Jonah Reyes');
        select.value = stage;
        select.dispatchEvent(new Event('change'));
        confirmMove();
        expect(noticeText()).toContain(`move to ${stage}`);
      }
    });

    it('stays quiet for stages the applicant is not emailed about', () => {
      render(true);
      drop(
        byName('Aisha Rahman'),
        KanbanStage.INTERVIEW,
        KanbanStage.SCREENING,
      );
      fixture.detectChanges();
      expect(noticeText()).toBe('');
    });

    it('replaces the notice and restarts its timer on a newer move', () => {
      render(true);
      drop(byName('Aisha Rahman'), KanbanStage.INTERVIEW, KanbanStage.OFFER);
      confirmMove();
      vi.advanceTimersByTime(NOTICE_MS - 1_000);
      const daniel = byName('Daniel Okafor');
      drop(daniel, KanbanStage.REJECTED, KanbanStage.INTERVIEW);
      confirmMove();
      vi.advanceTimersByTime(NOTICE_MS - 1_000);
      fixture.detectChanges();

      expect(noticeText()).toBe(
        emailNotice({ row: daniel, stage: KanbanStage.INTERVIEW }),
      );
    });
  });
});
