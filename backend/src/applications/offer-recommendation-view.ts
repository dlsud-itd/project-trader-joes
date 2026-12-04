import { desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../database/database.module.js';
import {
  type OfferRecommendationStatus,
  offerRecommendations,
  users,
} from '../database/schema.js';

/** A recommendation as staff see it, with who made and decided it. */
export type RecommendationView = {
  id: number;
  application_id: number;
  status: OfferRecommendationStatus;
  note: string;
  created_at: Date;
  recommended_by: StaffName | null;
  decided_by: StaffName | null;
  decided_at: Date | null;
  decision_note: string | null;
};

export type StaffName = { id: number; first_name: string; last_name: string };

/** The latest recommendation per application (pending or decided). */
export async function latestRecommendations(
  db: Database,
  ids: number[],
): Promise<Map<number, RecommendationView>> {
  const map = new Map<number, RecommendationView>();
  if (!ids.length) return map;
  const by = alias(users, 'recommender');
  const decider = alias(users, 'decider');
  const rows = await db
    .select({
      rec: offerRecommendations,
      by: { id: by.id, first_name: by.first_name, last_name: by.last_name },
      decider: {
        id: decider.id,
        first_name: decider.first_name,
        last_name: decider.last_name,
      },
    })
    .from(offerRecommendations)
    .leftJoin(by, eq(by.id, offerRecommendations.recommended_by))
    .leftJoin(decider, eq(decider.id, offerRecommendations.decided_by))
    .where(inArray(offerRecommendations.application_id, ids))
    .orderBy(
      desc(offerRecommendations.created_at),
      desc(offerRecommendations.id),
    );
  for (const { rec, by: recBy, decider: dec } of rows) {
    if (map.has(rec.application_id)) continue;
    map.set(rec.application_id, {
      id: rec.id,
      application_id: rec.application_id,
      status: rec.status,
      note: rec.note,
      created_at: rec.created_at,
      recommended_by: recBy?.id ? recBy : null,
      decided_by: dec?.id ? dec : null,
      decided_at: rec.decided_at,
      decision_note: rec.decision_note,
    });
  }
  return map;
}
