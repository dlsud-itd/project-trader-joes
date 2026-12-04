import { HttpClient, HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { KanbanStage } from './applications.models';
import { RejectReason } from './reject-reasons';

/** What happened. Values match the API. */
export type ActivityType =
  | 'applied'
  | 'stage_changed'
  | 'interview_scheduled'
  | 'interview_rescheduled'
  | 'interview_cancelled'
  | 'offer_recommended'
  | 'recommendation_withdrawn'
  | 'recommendation_approved'
  | 'recommendation_not_approved'
  | 'offer_accepted'
  | 'offer_declined'
  | 'applicant_message';

/** One line in an application's activity log. */
export type ActivityEvent = {
  id: number;
  application_id: number;
  type: ActivityType;
  actor_id: number | null;
  /** "Maria Santos", "Applicant", or null for the system. */
  actor_name: string | null;
  from_stage: KanbanStage | null;
  to_stage: KanbanStage | null;
  detail: string | null;
  created_at: string;
};

/** "moved them from Interview to Rejected", without the actor. */
export function activityText(e: ActivityEvent): string {
  switch (e.type) {
    case 'applied':
      return 'applied';
    case 'stage_changed':
      return e.from_stage
        ? `moved them from ${e.from_stage} to ${e.to_stage}`
        : `moved them to ${e.to_stage}`;
    case 'interview_scheduled':
      return 'scheduled an interview';
    case 'interview_rescheduled':
      return 'rescheduled the interview';
    case 'interview_cancelled':
      return 'cancelled the interview';
    case 'offer_recommended':
      return 'recommended an offer';
    case 'recommendation_withdrawn':
      return 'withdrew the offer recommendation';
    case 'recommendation_approved':
      return 'approved the offer recommendation';
    case 'recommendation_not_approved':
      return "didn't approve the offer recommendation";
    case 'offer_accepted':
      return 'accepted the offer';
    case 'offer_declined':
      return 'declined the offer';
    case 'applicant_message':
      return 'messaged the hiring team';
  }
}

/** Kinds of activity to filter by, with a short label each. */
export const ACTIVITY_KINDS: readonly { type: ActivityType; label: string }[] =
  [
    { type: 'stage_changed', label: 'Stage moves' },
    { type: 'applied', label: 'Applied' },
    { type: 'interview_scheduled', label: 'Interview scheduled' },
    { type: 'interview_rescheduled', label: 'Interview rescheduled' },
    { type: 'interview_cancelled', label: 'Interview cancelled' },
    { type: 'offer_recommended', label: 'Offer recommended' },
    { type: 'recommendation_withdrawn', label: 'Recommendation withdrawn' },
    { type: 'recommendation_approved', label: 'Recommendation approved' },
    {
      type: 'recommendation_not_approved',
      label: 'Recommendation not approved',
    },
    { type: 'offer_accepted', label: 'Offer accepted' },
    { type: 'offer_declined', label: 'Offer declined' },
    { type: 'applicant_message', label: 'Applicant messages' },
  ];

/** One row of the activity log across every applicant. */
export type AuditEvent = ActivityEvent & {
  applicant_name: string;
  posting_id: number;
  posting_title: string;
};

/** Filters for GET /api/activity; leave any out. Dates are YYYY-MM-DD. */
export type AuditFilters = {
  actor_id?: number | null;
  posting_id?: number | null;
  type?: ActivityType | null;
  from?: string | null;
  to?: string | null;
  before?: number | null;
};

export type AuditPage = {
  events: AuditEvent[];
  /** Send as `before` for older rows; null when there are no more. */
  next_before: number | null;
};

/** The same sentence with the applicant's name instead of "them". */
export function auditText(e: AuditEvent): string {
  return activityText(e).replace(/\bthem\b/, e.applicant_name);
}

/** The filters that are set, as query parameters. */
function queryOf(filters: AuditFilters): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value !== null && value !== undefined && value !== '') {
      params[key] = String(value);
    }
  }
  return params;
}

/** Calls /api/applications/:id/activity and /api/activity. Staff only. */
@Injectable({ providedIn: 'root' })
export class ActivityService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiUrl}/applications`;

  list(id: number): Observable<ActivityEvent[]> {
    return this.http.get<ActivityEvent[]>(`${this.api}/${id}/activity`);
  }

  /** The log across every applicant, newest first. Managers only. */
  listAll(filters: AuditFilters = {}): Observable<AuditPage> {
    return this.http.get<AuditPage>(`${environment.apiUrl}/activity`, {
      params: queryOf(filters),
    });
  }

  /**
   * Everything the filters match as a formatted Excel file (up to 5,000 rows; paging
   * is ignored). The `X-Rows-Left-Out` header is "true" when there were
   * more. Managers only.
   */
  exportExcel(filters: AuditFilters = {}): Observable<HttpResponse<Blob>> {
    return this.http.get(`${environment.apiUrl}/activity/export`, {
      params: queryOf({ ...filters, before: null }),
      responseType: 'blob',
      observe: 'response',
    });
  }
}

/** What happened to one applicant in a bulk move. */
export type BulkMoveResult =
  | { id: number; ok: true; kanban_stage: KanbanStage }
  | { id: number; ok: false; error: string };

/** Moves several applicants to one stage. Managers only. */
@Injectable({ providedIn: 'root' })
export class BulkMoveService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiUrl}/applications/bulk-stage`;

  move(
    ids: number[],
    kanban_stage: KanbanStage,
    reason?: RejectReason | null,
  ): Observable<BulkMoveResult[]> {
    return this.http
      .post<{ message: string; results: BulkMoveResult[] }>(this.api, {
        ids,
        kanban_stage,
        ...(reason ? { reason } : {}),
      })
      .pipe(map((res) => res.results));
  }
}
