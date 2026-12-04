import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { InterviewMode } from '../../core/interviews';
import { InterviewDialog } from './interview-dialog';

const URL = `${environment.apiUrl}/applications/7/interviews`;

describe('InterviewDialog', () => {
  let fixture: ComponentFixture<InterviewDialog>;
  let http: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const form = () => fixture.componentInstance['form'];
  const submit = () => {
    el().querySelector('form')!.dispatchEvent(new Event('submit'));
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
      imports: [InterviewDialog],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(InterviewDialog);
    fixture.componentRef.setInput('applicationId', 7);
    fixture.componentRef.setInput('applicantName', 'Juan Dela Cruz');
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    fixture.componentInstance.open();
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('asks for a time and a link before sending anything', () => {
    submit();
    expect(el().textContent).toContain('Pick a date and a start time.');
    http.expectNone(URL);

    form().patchValue({
      date: '2099-12-09',
      time: '14:00',
      meeting_url: 'meet',
    });
    submit();
    expect(el().textContent).toContain('starting with https://');
    http.expectNone(URL);
  });

  it('refuses a time in the past', () => {
    form().patchValue({
      date: '2020-01-01',
      time: '09:00',
      meeting_url: 'https://meet.google.com/abc',
    });
    submit();
    expect(el().textContent).toContain('Pick a time in the future.');
    http.expectNone(URL);
  });

  it('sends the time in UTC, and only the detail the mode needs', () => {
    let scheduled = false;
    fixture.componentInstance.scheduled.subscribe(() => (scheduled = true));
    form().patchValue({
      date: '2099-12-09',
      time: '14:00',
      mode: InterviewMode.IN_PERSON,
      location: ' 5F, Tower One ',
      meeting_url: 'https://left.over/link',
      notes: '  ',
    });
    submit();
    const req = http.expectOne(URL);
    expect(req.request.body).toEqual({
      scheduled_at: '2099-12-09T06:00:00.000Z',
      duration_minutes: 60,
      mode: 'in_person',
      location: '5F, Tower One',
      meeting_url: null,
      notes: null,
    });
    req.flush({
      message: 'ok',
      interview: { id: 1 },
      kanban_stage: 'Interview',
    });
    expect(scheduled).toBe(true);
  });

  it('keeps what was typed and shows why when saving fails', () => {
    form().patchValue({
      date: '2099-12-09',
      time: '14:00',
      meeting_url: 'https://meet.google.com/abc',
    });
    submit();
    http
      .expectOne(URL)
      .flush(
        { error: 'Interviews can only be scheduled before an offer.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();
    expect(el().textContent).toContain('only be scheduled before an offer');
    expect(form().getRawValue().meeting_url).toBe(
      'https://meet.google.com/abc',
    );
  });

  it('warns about an overlap, and books anyway when asked', () => {
    form().patchValue({
      date: '2099-12-09',
      time: '14:00',
      meeting_url: 'https://meet.google.com/abc',
    });
    submit();
    const first = http.expectOne(URL);
    expect(first.request.body.allow_overlap).toBeUndefined();
    first.flush(
      {
        error: 'You already have an interview with Ana Cruz then: 2:00 PM.',
        overlap: true,
      },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();
    expect(el().textContent).toContain('already have an interview with Ana');
    // Not shown as a plain error.
    expect(el().querySelector('.tf-alert--error')).toBeNull();

    const bookAnyway = [...el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Book anyway'),
    )!;
    bookAnyway.click();
    const second = http.expectOne(URL);
    expect(second.request.body.allow_overlap).toBe(true);
    second.flush({ message: 'ok', interview: {}, kanban_stage: 'Interview' });
  });
});
