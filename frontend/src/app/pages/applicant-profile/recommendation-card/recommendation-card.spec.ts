import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import {
  KanbanStage,
  OfferRecommendation,
  RecommendationStatus,
} from '../../../core/applications';
import { UserRole } from '../../../core/auth/auth.models';
import { AuthService } from '../../../core/auth/auth.service';
import { RecommendationCard } from './recommendation-card';

const URL = `${environment.apiUrl}/applications/11/offer-recommendation`;

const PENDING: OfferRecommendation = {
  id: 1,
  application_id: 11,
  status: RecommendationStatus.PENDING,
  note: 'Strong interview; can start in January.',
  created_at: '2026-12-03T06:00:00Z',
  recommended_by: { id: 2, first_name: 'Juan', last_name: 'Reyes' },
  decided_by: null,
  decided_at: null,
  decision_note: null,
};

describe('RecommendationCard', () => {
  let fixture: ComponentFixture<RecommendationCard>;
  let http: HttpTestingController;
  let moved: KanbanStage[];
  const el = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === label,
    );
  const settle = () => fixture.detectChanges();

  function render(
    role: UserRole,
    existing: OfferRecommendation | null,
    stage = KanbanStage.INTERVIEW,
    userId = 2,
  ) {
    HTMLDialogElement.prototype.showModal ??= function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    TestBed.configureTestingModule({
      imports: [RecommendationCard],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            user: signal({ id: userId }),
            hasRole: (r: UserRole) => r === role,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(RecommendationCard);
    fixture.componentRef.setInput('applicationId', 11);
    fixture.componentRef.setInput('applicantName', 'Paula Mitchel Ng');
    fixture.componentRef.setInput('postingTitle', 'Web Developer');
    fixture.componentRef.setInput('stage', stage);
    moved = [];
    fixture.componentInstance.stageChanged.subscribe((s) => moved.push(s));
    http = TestBed.inject(HttpTestingController);
    settle();
    http.expectOne(URL).flush(existing);
    settle();
  }

  afterEach(() => http.verify());

  it('lets a recruiter recommend, with a reason, without telling the applicant', () => {
    render(UserRole.RECRUITER, null);
    button('Recommend for offer')!.click();
    settle();
    const send = button('Send recommendation')!;
    expect(send.disabled).toBe(true);
    expect(el().querySelector('dialog')?.textContent).toContain(
      "won't be told anything",
    );

    const box = el().querySelector('textarea')!;
    box.value = 'Strong interview; can start in January.';
    box.dispatchEvent(new Event('input'));
    settle();
    send.click();
    const req = http.expectOne(URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      note: 'Strong interview; can start in January.',
    });
    req.flush({ message: 'ok', recommendation: PENDING });
    settle();
    expect(el().textContent).toContain('Juan Reyes recommends an offer');
    expect(moved).toEqual([]);
  });

  it('only offers Recommend at Interview', () => {
    render(UserRole.RECRUITER, null, KanbanStage.SCREENING);
    expect(button('Recommend for offer')).toBeUndefined();
  });

  it('lets the recruiter who made it withdraw, but not approve', () => {
    render(UserRole.RECRUITER, PENDING);
    expect(button('Approve and send offer')).toBeUndefined();
    button('Withdraw')!.click();
    settle();
    button('Yes, withdraw')!.click();
    const req = http.expectOne(URL);
    expect(req.request.method).toBe('DELETE');
    req.flush({
      message: 'ok',
      recommendation: { ...PENDING, status: RecommendationStatus.WITHDRAWN },
    });
    settle();
    expect(el().textContent).toContain('was withdrawn');
  });

  it('lets a manager approve, which sends the offer', () => {
    render(UserRole.MANAGER, PENDING, KanbanStage.INTERVIEW, 1);
    button('Approve and send offer')!.click();
    settle();
    expect(el().querySelector('dialog')?.textContent).toContain(
      'can’t be taken back',
    );
    el().querySelector<HTMLButtonElement>('dialog .tf-btn--primary')!.click();
    const req = http.expectOne(`${URL}/approve`);
    req.flush({
      message: 'ok',
      recommendation: { ...PENDING, status: RecommendationStatus.APPROVED },
    });
    settle();
    expect(moved).toEqual([KanbanStage.OFFER]);
  });

  it('lets a manager not approve and move them to Rejected', () => {
    render(UserRole.MANAGER, PENDING, KanbanStage.INTERVIEW, 1);
    button("Don't approve")!.click();
    settle();
    const rejected = el().querySelectorAll<HTMLInputElement>(
      'dialog input[type=radio]',
    )[1];
    rejected.click();
    settle();
    el().querySelector('dialog textarea')!.dispatchEvent(new Event('input'));
    const confirm = el().querySelector<HTMLButtonElement>(
      'dialog .tf-btn--danger',
    )!;
    expect(confirm.textContent).toContain('Reject and email');
    confirm.click();
    const req = http.expectOne(`${URL}/decline`);
    expect(req.request.body).toEqual({ reason: undefined, next: 'rejected' });
    req.flush({
      message: 'ok',
      recommendation: { ...PENDING, status: RecommendationStatus.NOT_APPROVED },
    });
    settle();
    expect(moved).toEqual([KanbanStage.REJECTED]);
  });

  it('keeps the dialog open with the reason when saving fails', () => {
    render(UserRole.MANAGER, PENDING, KanbanStage.INTERVIEW, 1);
    button('Approve and send offer')!.click();
    settle();
    el().querySelector<HTMLButtonElement>('dialog .tf-btn--primary')!.click();
    http.expectOne(`${URL}/approve`).flush(
      {
        error: 'There is no offer recommendation waiting on this applicant.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    // It reloads to show where things stand now.
    http.expectOne(URL).flush(null);
    settle();
    expect(el().querySelector('dialog')?.open).toBe(true);
    expect(el().querySelector('dialog')?.textContent).toContain(
      'no offer recommendation waiting',
    );
  });
});
