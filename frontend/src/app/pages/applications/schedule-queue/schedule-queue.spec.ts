import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { TEST_APPLICATIONS } from '../test-applications';
import { ScheduleQueue, ScheduleQueueResult } from './schedule-queue';

const ROWS = TEST_APPLICATIONS.slice(0, 3);
const url = (id: number) =>
  `${environment.apiUrl}/applications/${id}/interviews`;

describe('ScheduleQueue', () => {
  let fixture: ComponentFixture<ScheduleQueue>;
  let http: HttpTestingController;
  let done: ScheduleQueueResult | null;
  let booked: number[];

  const el = () => fixture.nativeElement as HTMLElement;
  const title = () =>
    (el().querySelector('h2')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const button = (label: string) =>
    Array.from(el().querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === label,
    )!;
  const click = (label: string) => {
    button(label).click();
    fixture.detectChanges();
  };
  const form = () => el().querySelector('form')!;
  const fill = () => {
    const set = (name: string, value: string) => {
      const input = form().querySelector<HTMLInputElement>(
        `[formControlName="${name}"]`,
      )!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('date', '2099-12-09');
    set('time', '14:00');
    set('meeting_url', 'https://meet.google.com/abc');
    form().dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    TestBed.configureTestingModule({
      imports: [ScheduleQueue],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(ScheduleQueue);
    http = TestBed.inject(HttpTestingController);
    done = null;
    booked = [];
    fixture.componentInstance.done.subscribe((r) => (done = r));
    fixture.componentInstance.scheduled.subscribe(({ row }) =>
      booked.push(row.id),
    );
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('schedules each one in turn, skipping and stopping on request', () => {
    fixture.componentInstance.start(ROWS);
    fixture.detectChanges();
    expect(title()).toContain('1 of 3');
    expect(el().textContent).toContain(ROWS[0].full_name);

    fill();
    http
      .expectOne(url(ROWS[0].id))
      .flush({ kanban_stage: 'Interview', interview: { id: 1 } });
    fixture.detectChanges();
    expect(booked).toEqual([ROWS[0].id]);
    expect(title()).toContain('2 of 3');
    expect(el().textContent).toContain(ROWS[1].full_name);

    click('Skip for now');
    expect(title()).toContain('3 of 3');

    click('Stop');
    expect(done).toEqual({ scheduled: 1, left: 2 });
  });

  it('finishes after the last one', () => {
    fixture.componentInstance.start(ROWS.slice(0, 1));
    fixture.detectChanges();
    expect(title()).not.toContain(' of ');
    click('Skip for now');
    expect(done).toEqual({ scheduled: 0, left: 1 });
  });

  it('does nothing for an empty list', () => {
    fixture.componentInstance.start([]);
    fixture.detectChanges();
    expect(el().querySelector('dialog')?.open).toBeFalsy();
    expect(done).toBeNull();
  });
});
