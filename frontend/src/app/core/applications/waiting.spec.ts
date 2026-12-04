import { KanbanStage, OfferResponse } from './applications.models';
import {
  noAnswerFor,
  STUCK_DAYS,
  unansweredOffer,
  waitingDays,
} from './waiting';

const NOW = new Date('2026-12-03T00:00:00Z');
const daysAgo = (n: number) =>
  new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString();

const row = (
  kanban_stage: KanbanStage,
  stage_since: string | undefined,
  offer_response: OfferResponse | null = null,
) => ({
  kanban_stage,
  stage_since,
  offer_response,
  submitted_at: daysAgo(30),
});

describe('waitingDays', () => {
  it('counts days in the current stage once it reaches the limit', () => {
    expect(waitingDays(row(KanbanStage.SCREENING, daysAgo(9)), NOW)).toBe(9);
    expect(
      waitingDays(row(KanbanStage.SCREENING, daysAgo(STUCK_DAYS - 1)), NOW),
    ).toBeNull();
  });

  it('falls back to the apply date when they never moved', () => {
    expect(waitingDays(row(KanbanStage.APPLIED, undefined), NOW)).toBe(30);
  });

  it('ignores closed stages and answered offers', () => {
    expect(waitingDays(row(KanbanStage.REJECTED, daysAgo(20)), NOW)).toBeNull();
    expect(
      waitingDays(
        row(KanbanStage.OFFER, daysAgo(20), OfferResponse.ACCEPTED),
        NOW,
      ),
    ).toBeNull();
    expect(waitingDays(row(KanbanStage.OFFER, daysAgo(20)), NOW)).toBe(20);
  });
});

describe('unansweredOffer', () => {
  it('says how long an offer has waited for an answer', () => {
    expect(unansweredOffer(row(KanbanStage.OFFER, daysAgo(5)), NOW)).toBe(
      'Waiting for their answer · 5 days',
    );
    expect(unansweredOffer(row(KanbanStage.OFFER, daysAgo(1)), NOW)).toBe(
      'Waiting for their answer · 1 day',
    );
    expect(
      unansweredOffer(row(KanbanStage.OFFER, NOW.toISOString()), NOW),
    ).toBe('Waiting for their answer');
  });

  it('is null once answered, or outside Offer', () => {
    expect(
      unansweredOffer(
        row(KanbanStage.OFFER, daysAgo(5), OfferResponse.ACCEPTED),
        NOW,
      ),
    ).toBeNull();
    expect(
      unansweredOffer(row(KanbanStage.INTERVIEW, daysAgo(5)), NOW),
    ).toBeNull();
  });
});

describe('noAnswerFor', () => {
  it('reads as plain words', () => {
    expect(noAnswerFor(NOW.toISOString(), NOW)).toBe('no answer yet');
    expect(noAnswerFor(daysAgo(1), NOW)).toBe('no answer for 1 day');
    expect(noAnswerFor(daysAgo(12), NOW)).toBe('no answer for 12 days');
  });
});
