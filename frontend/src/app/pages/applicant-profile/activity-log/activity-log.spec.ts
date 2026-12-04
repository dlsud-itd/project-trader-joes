import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { ActivityEvent, KanbanStage } from '../../../core/applications';
import { ActivityLog } from './activity-log';

const event = (id: number, extra: Partial<ActivityEvent>): ActivityEvent => ({
  id,
  application_id: 11,
  type: 'stage_changed',
  actor_id: 1,
  actor_name: 'Maria Santos',
  from_stage: null,
  to_stage: null,
  detail: null,
  created_at: `2026-12-0${id}T06:00:00Z`,
  ...extra,
});

describe('ActivityLog', () => {
  it('lists who did what, newest first, and folds older ones', () => {
    TestBed.configureTestingModule({
      imports: [ActivityLog],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(ActivityLog);
    fixture.componentRef.setInput('applicationId', 11);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(`${environment.apiUrl}/applications/11/activity`).flush([
      event(1, { type: 'applied', actor_id: null, actor_name: 'Applicant' }),
      event(2, {
        from_stage: KanbanStage.APPLIED,
        to_stage: KanbanStage.SCREENING,
      }),
      event(3, {
        type: 'interview_scheduled',
        detail: 'Wed, Dec 9 · 2:00 PM, online.',
      }),
      event(4, {
        type: 'offer_recommended',
        actor_name: 'Juan Reyes',
        detail: 'Strong.',
      }),
      event(5, { type: 'recommendation_approved' }),
      event(6, {
        from_stage: KanbanStage.INTERVIEW,
        to_stage: KanbanStage.OFFER,
        detail: 'Applicant emailed.',
      }),
    ]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const items = Array.from(el.querySelectorAll('.log__item')).map((li) =>
      li.querySelector('.log__what')?.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(items[0]).toBe('Maria Santos moved them from Interview to Offer');
    expect(items).toHaveLength(5);
    expect(el.textContent).toContain('Show 1 older');
    (el.querySelector('.more') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Applicant applied');
    http.verify();
  });
});
