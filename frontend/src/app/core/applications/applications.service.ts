import { RejectReason } from './reject-reasons';
import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ApplicationRow,
  KanbanStage,
  MyApplication,
  OfferResponse,
  OfferResponseResult,
  StageUpdate,
  StageUpdateResponse,
} from './applications.models';

/**
 * Calls /api/applications. Listing and viewing are staff only; applicants
 * see their own through getMine().
 */
@Injectable({ providedIn: 'root' })
export class ApplicationsService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiUrl}/applications`;

  /** Every application, newest first, with its AI screening. */
  list(): Observable<ApplicationRow[]> {
    return this.http.get<ApplicationRow[]>(this.api);
  }

  /** The signed-in applicant's own applications, newest first. */
  getMine(): Observable<MyApplication[]> {
    return this.http.get<MyApplication[]>(`${this.api}/mine`);
  }

  /**
   * The applicant accepts or declines their offer. 409 when there's no
   * open offer any more (already answered, or moved by the team).
   */
  respondToOffer(
    id: number,
    response: OfferResponse,
  ): Observable<MyApplication> {
    const action = response === OfferResponse.ACCEPTED ? 'accept' : 'decline';
    return this.http
      .post<OfferResponseResult>(`${this.api}/${id}/offer/${action}`, {})
      .pipe(map((res: OfferResponseResult) => res.application));
  }

  /**
   * The applicant writes to the hiring team about an offer they answered.
   * Replies come to their email. 409 before answering, 429 when they've
   * sent too many, 503 when it couldn't be sent.
   */
  contactTeam(id: number, message: string): Observable<void> {
    return this.http
      .post(`${this.api}/${id}/contact`, { message })
      .pipe(map(() => undefined));
  }

  /** One application, for the profile page; 404 when it doesn't exist. */
  get(id: number): Observable<ApplicationRow> {
    return this.http.get<ApplicationRow>(`${this.api}/${id}`);
  }

  /** Moves an application to another pipeline stage. Managers only. */
  /** `reason` is only sent (and kept) for a move to Rejected. */
  updateStage(
    id: number,
    kanban_stage: KanbanStage,
    reason?: RejectReason | null,
  ): Observable<StageUpdate> {
    return this.http
      .patch<StageUpdateResponse>(`${this.api}/${id}/stage`, {
        kanban_stage,
        ...(reason ? { reason } : {}),
      })
      .pipe(map((res: StageUpdateResponse) => res.application));
  }
}
