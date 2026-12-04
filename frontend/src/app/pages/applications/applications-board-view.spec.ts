import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Route, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { environment } from '../../../environments/environment';
import { ApplicationRow, KanbanStage } from '../../core/applications';
import { UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { Applications, moveFailedMessage } from './applications';
import { TEST_APPLICATIONS } from './test-applications';

const LIST_URL = `${environment.apiUrl}/applications`;
const stageUrl = (id: number) => `${LIST_URL}/${id}/stage`;

const byName = (name: string): ApplicationRow =>
  TEST_APPLICATIONS.find(
    (r: ApplicationRow) => r.full_name === name,
  ) as ApplicationRow;

/** The real `/pipeline` route from app.routes.ts. */
const pipelineRoute = routes
  .flatMap((r: Route) => r.children ?? [])
  .find((r: Route) => r.path === 'pipeline') as Route;

@Component({ template: '' })
class ProfileStub {}

describe('Applications board view', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let router: Router;

  const el = () => harness.routeNativeElement as HTMLElement;
  const cardNames = (root: Element): (string | undefined)[] =>
    Array.from(root.querySelectorAll('.card__name')).map((n: Element) =>
      n.textContent?.trim(),
    );
  const columnOf = (name: string): string | undefined =>
    Array.from(el().querySelectorAll('.column'))
      .find((c: Element) => cardNames(c).includes(name))
      ?.querySelector('.column__head .tf-stage')
      ?.textContent?.trim();
  const viewButton = (label: string): HTMLButtonElement =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('.views__btn')).find(
      (b: HTMLButtonElement) => b.textContent?.includes(label),
    ) as HTMLButtonElement;
  const moveSelect = (name: string): HTMLSelectElement =>
    el().querySelector<HTMLSelectElement>(
      `.card__move[aria-label="Stage for ${name}"]`,
    ) as HTMLSelectElement;

  const listNames = (): (string | undefined)[] =>
    Array.from(el().querySelectorAll('.who__name')).map((n: Element) =>
      n.textContent?.trim(),
    );

  async function open(url: string, isManager: boolean = true) {
    const role = isManager ? UserRole.MANAGER : UserRole.RECRUITER;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          pipelineRoute,
          { path: 'applications', component: Applications },
          { path: 'applications/:id', component: ProfileStub },
        ]),
        {
          provide: AuthService,
          useValue: {
            hasRole: (...roles: UserRole[]) => roles.includes(role),
            user: signal({ id: isManager ? 1 : 2, role }),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    http.expectOne(LIST_URL).flush(structuredClone(TEST_APPLICATIONS));
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  /** Picks a new stage from the card's menu, as a manager would. */
  /** Picks a stage from the card's menu, saying yes to any confirm step. */
  function moveWithMenu(name: string, stage: KanbanStage) {
    HTMLDialogElement.prototype.showModal ??= function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    const select = moveSelect(name);
    select.value = stage;
    select.dispatchEvent(new Event('change'));
    harness.detectChanges();
    el()
      .querySelector<HTMLButtonElement>(
        'dialog[open] .tf-btn--primary, dialog[open] .tf-btn--danger',
      )
      ?.click();
    harness.detectChanges();
  }

  afterEach(() => http.verify());

  it('says what each view is for', async () => {
    await open('/applications?view=board');
    expect(el().querySelector('app-view-purpose')?.textContent).toContain(
      'Stage board: Move applicants through hiring stages',
    );
    viewButton('Review list').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(el().querySelector('app-view-purpose')?.textContent).toContain(
      'Review list: Read resumes and AI fit scores',
    );
  });

  it('opens the board from ?view=board', async () => {
    await open('/applications?view=board');
    expect(el().querySelectorAll('.column').length).toBe(6);
    expect(el().querySelector('.list__head')).toBeNull();
    expect(viewButton('Stage board').getAttribute('aria-pressed')).toBe('true');
  });

  it('shows the list when there is no view in the URL', async () => {
    await open('/applications');
    expect(el().querySelector('.list__head')).not.toBeNull();
    expect(el().querySelector('.column')).toBeNull();
    expect(viewButton('Review list').getAttribute('aria-pressed')).toBe('true');
  });

  it('switches views and keeps the choice in the URL', async () => {
    await open('/applications');
    viewButton('Stage board').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(router.url).toBe('/applications?view=board');
    expect(el().querySelectorAll('.column').length).toBe(6);

    viewButton('Review list').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(router.url).toBe('/applications');
  });

  it('applies the same search filters as the list', async () => {
    await open('/applications?view=board');
    const posting = el().querySelector<HTMLSelectElement>(
      'select[formControlName=postingId]',
    ) as HTMLSelectElement;
    posting.selectedIndex = Array.from(posting.options).findIndex(
      (o: HTMLOptionElement) => o.textContent?.trim() === 'QA Analyst',
    );
    posting.dispatchEvent(new Event('change'));
    harness.detectChanges();

    expect(cardNames(el()).sort()).toEqual([
      'Daniel Okafor',
      'Kenji Watanabe',
      'Sofia Alvarez',
    ]);
  });

  it('moves the card at once and saves the stage', async () => {
    await open('/applications?view=board');
    const aisha = byName('Aisha Rahman');
    moveWithMenu('Aisha Rahman', KanbanStage.OFFER);

    // Moved before the server answers, and locked while saving.
    expect(columnOf('Aisha Rahman')).toBe(KanbanStage.OFFER);
    expect(moveSelect('Aisha Rahman').disabled).toBe(true);

    const req = http.expectOne(stageUrl(aisha.id));
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ kanban_stage: 'Offer' });
    req.flush({
      message: 'Application stage updated successfully.',
      application: {
        id: aisha.id,
        kanban_stage: 'Offer',
        updated_at: '2026-11-06T03:00:00Z',
      },
    });
    harness.detectChanges();

    expect(columnOf('Aisha Rahman')).toBe(KanbanStage.OFFER);
    expect(moveSelect('Aisha Rahman').disabled).toBe(false);
    expect(el().querySelector('.tf-alert--error')).toBeNull();
  });

  it('moves the card back and explains when saving fails', async () => {
    await open('/applications?view=board');
    const aisha = byName('Aisha Rahman');
    moveWithMenu('Aisha Rahman', KanbanStage.OFFER);

    http
      .expectOne(stageUrl(aisha.id))
      .flush(null, { status: 500, statusText: 'Server Error' });
    harness.detectChanges();

    expect(columnOf('Aisha Rahman')).toBe(KanbanStage.INTERVIEW);
    expect(moveSelect('Aisha Rahman').value).toBe(KanbanStage.INTERVIEW);
    expect(el().querySelector('.tf-alert--error')?.textContent).toContain(
      moveFailedMessage({ row: aisha, stage: KanbanStage.OFFER }),
    );
  });

  it('shows the server message when the move is refused', async () => {
    await open('/applications?view=board');
    const aisha = byName('Aisha Rahman');
    moveWithMenu('Aisha Rahman', KanbanStage.OFFER);

    http
      .expectOne(stageUrl(aisha.id))
      .flush(
        { error: 'You do not have permission to do that.' },
        { status: 403, statusText: 'Forbidden' },
      );
    harness.detectChanges();

    expect(columnOf('Aisha Rahman')).toBe(KanbanStage.INTERVIEW);
    expect(el().querySelector('.tf-alert--error')?.textContent).toContain(
      'You do not have permission to do that.',
    );
  });

  it('lets recruiters move applicants too', async () => {
    await open('/applications?view=board', false);
    expect(el().querySelectorAll('.column').length).toBe(6);
    expect(el().querySelector('.card__move')).not.toBeNull();
    // ...but making an offer is the manager's call.
    const offer = Array.from(
      el().querySelectorAll<HTMLOptionElement>('.card__move option'),
    ).filter((o) => o.value === 'Offer' && !o.selected);
    expect(offer.length).toBeGreaterThan(0);
    expect(offer.every((o) => o.disabled)).toBe(true);
  });

  it('after a bulk move to Interview, schedules each one in turn', async () => {
    await open('/applications?view=board');
    const names = ['Jonah Reyes', 'Hana Kim'];
    for (const name of names) {
      el()
        .querySelector<HTMLInputElement>(
          `.lead__pick[aria-label="Select ${name}"]`,
        )!
        .click();
      harness.detectChanges();
    }
    const stageMenu = el().querySelector<HTMLSelectElement>('.bar select')!;
    stageMenu.value = KanbanStage.INTERVIEW;
    stageMenu.dispatchEvent(new Event('change'));
    harness.detectChanges();
    el().querySelector<HTMLButtonElement>('.bar .tf-btn--primary')!.click();
    harness.detectChanges();
    el()
      .querySelector<HTMLButtonElement>('dialog[open] .tf-btn--primary')!
      .click();
    harness.detectChanges();

    http.expectOne(`${LIST_URL}/bulk-stage`).flush({
      message: 'Moved 2 of 2 applicants.',
      results: names.map((n) => ({
        id: byName(n).id,
        ok: true,
        kanban_stage: KanbanStage.INTERVIEW,
      })),
    });
    harness.detectChanges();

    const walk = () =>
      el().querySelector('app-schedule-queue dialog[open]') as HTMLElement;
    expect(walk().querySelector('h2')?.textContent).toContain('1 of 2');
    Array.from(walk().querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Stop')!
      .click();
    harness.detectChanges();
    expect(el().querySelector('.bulk-notice')?.textContent).toContain(
      '0 scheduled; 2 still need a time',
    );
  });

  it('sends /pipeline to the board view', async () => {
    await open('/pipeline');
    expect(router.url).toBe('/applications?view=board');
    expect(el().querySelectorAll('.column').length).toBe(6);
  });

  describe('filters from a link (dashboard)', () => {
    it('opens with the stage filter applied', async () => {
      await open('/applications?view=board&stage=Screening');
      const shown = cardNames(el()).sort();
      expect(shown).toEqual([
        'Kenji Watanabe',
        'Mei-Lin Chen',
        'Sofia Alvarez',
      ]);
      expect(
        el().querySelector<HTMLSelectElement>('select[formControlName=stage]')
          ?.selectedOptions[0].textContent,
      ).toContain('Screening');
    });

    it('combines posting and "awaiting my rating"', async () => {
      await open('/applications?posting=2&review=unrated');
      expect(listNames()).toEqual(['Sofia Alvarez']);
    });

    it('has no "My postings" filter', async () => {
      await open('/applications', false);
      expect(el().textContent).not.toContain('My postings');
    });

    it('keeps your own changes when you switch views', async () => {
      await open('/applications?stage=Screening');
      Array.from(el().querySelectorAll<HTMLButtonElement>('button'))
        .find((b: HTMLButtonElement) =>
          b.textContent?.includes('Clear filters'),
        )
        ?.click();
      harness.detectChanges();
      viewButton('Stage board').click();
      await harness.fixture.whenStable();
      harness.detectChanges();
      expect(cardNames(el())).toHaveLength(TEST_APPLICATIONS.length);
    });
  });

  it('shows the team rating and note count on each card', async () => {
    await open('/applications?view=board');
    const card = Array.from(el().querySelectorAll('.card')).find((c: Element) =>
      c.textContent?.includes('Mei-Lin Chen'),
    ) as Element;
    expect(card.querySelector('app-rating-average')?.textContent).toContain(
      '4.5',
    );
    expect(card.querySelector('app-note-count')?.textContent).toContain('3');
    const hana = Array.from(el().querySelectorAll('.card')).find((c: Element) =>
      c.textContent?.includes('Hana Kim'),
    ) as Element;
    expect(hana.querySelector('app-rating-average')).toBeNull();
    expect(hana.querySelector('.notes')).toBeNull();
  });
});
