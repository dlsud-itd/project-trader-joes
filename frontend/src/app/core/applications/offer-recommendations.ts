import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Where a recruiter's offer recommendation stands. Values match the API. */
export enum RecommendationStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  NOT_APPROVED = 'not_approved',
  WITHDRAWN = 'withdrawn',
}

export type StaffName = { id: number; first_name: string; last_name: string };

/** A recruiter asking a manager to make an offer. The applicant isn't told. */
export type OfferRecommendation = {
  id: number;
  application_id: number;
  status: RecommendationStatus;
  note: string;
  created_at: string;
  recommended_by: StaffName | null;
  decided_by: StaffName | null;
  decided_at: string | null;
  decision_note: string | null;
};

/** What happens to the applicant when a manager doesn't approve. */
export enum NotApprovedNext {
  INTERVIEW = 'interview',
  REJECTED = 'rejected',
}

/** Same limits as the API. */
export const RECOMMENDATION_NOTE_MIN = 10;
export const RECOMMENDATION_NOTE_MAX = 1000;

type RecommendationResponse = {
  message: string;
  recommendation: OfferRecommendation;
};

/** "Juan Reyes", or a fallback when the account is gone. */
export const staffName = (s: StaffName | null, fallback = 'A former user') =>
  s ? `${s.first_name} ${s.last_name}`.trim() : fallback;

/** Calls /api/applications/:id/offer-recommendation. Staff only. */
@Injectable({ providedIn: 'root' })
export class OfferRecommendationsService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiUrl}/applications`;

  /** The latest one (pending or decided), or null. */
  get(id: number): Observable<OfferRecommendation | null> {
    return this.http.get<OfferRecommendation | null>(this.url(id));
  }

  /** Recruiters, at Interview. Emails the managers, not the applicant. */
  recommend(id: number, note: string): Observable<OfferRecommendation> {
    return this.pick(
      this.http.post<RecommendationResponse>(this.url(id), { note }),
    );
  }

  /** The recruiter who made it. */
  withdraw(id: number): Observable<OfferRecommendation> {
    return this.pick(this.http.delete<RecommendationResponse>(this.url(id)));
  }

  /** Managers: moves the applicant to Offer, which emails them. */
  approve(id: number): Observable<OfferRecommendation> {
    return this.pick(
      this.http.post<RecommendationResponse>(`${this.url(id)}/approve`, {}),
    );
  }

  /** Managers: keep at Interview (nothing sent) or move to Rejected. */
  decline(
    id: number,
    reason: string,
    next: NotApprovedNext,
  ): Observable<OfferRecommendation> {
    return this.pick(
      this.http.post<RecommendationResponse>(`${this.url(id)}/decline`, {
        reason: reason || undefined,
        next,
      }),
    );
  }

  private pick(
    request: Observable<RecommendationResponse>,
  ): Observable<OfferRecommendation> {
    return request.pipe(
      map((res: RecommendationResponse) => res.recommendation),
    );
  }

  private url(id: number): string {
    return `${this.api}/${id}/offer-recommendation`;
  }
}
