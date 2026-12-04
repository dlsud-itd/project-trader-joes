import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { applicantLink, KanbanStage } from '../../../core/applications';
import { UnansweredOffers } from './unanswered-offers';

describe('UnansweredOffers', () => {
  const render = (total: number) => {
    TestBed.configureTestingModule({
      imports: [UnansweredOffers],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(UnansweredOffers);
    fixture.componentRef.setInput('offers', [
      {
        application_id: 9,
        full_name: 'Ana Cruz',
        posting_title: 'QA Analyst',
        offered_at: new Date(Date.now() - 4 * 86_400_000).toISOString(),
      },
    ]);
    fixture.componentRef.setInput('total', total);
    fixture.componentRef.setInput(
      'allLink',
      applicantLink({ stage: KanbanStage.OFFER }),
    );
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('lists offers with how long they have waited', () => {
    const el = render(1);
    expect(el.textContent).toContain('Waiting on the applicant');
    expect(el.textContent).toContain('Ana Cruz');
    expect(el.textContent).toContain('no answer for 4 days');
    expect(
      el.querySelector('a[aria-label="View Ana Cruz"]')?.getAttribute('href'),
    ).toBe('/applications/9');
  });

  it('offers to see all when more are waiting than listed', () => {
    expect(render(6).textContent).toContain('See all 6');
  });
});
