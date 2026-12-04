import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  Interview,
  InterviewInput,
  InterviewResponse,
  ScheduleInterviewResponse,
} from './interviews.models';

/** Calls /api/applications/:id/interviews. Staff only. */
@Injectable({ providedIn: 'root' })
export class InterviewsService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiUrl}/applications`;

  list(applicationId: number): Observable<Interview[]> {
    return this.http.get<Interview[]>(this.url(applicationId));
  }

  /** Books it and moves the applicant to Interview; emails them. */
  schedule(
    applicationId: number,
    input: InterviewInput,
  ): Observable<ScheduleInterviewResponse> {
    return this.http.post<ScheduleInterviewResponse>(
      this.url(applicationId),
      input,
    );
  }

  /** A new time or place emails the applicant. */
  update(
    applicationId: number,
    interviewId: number,
    input: Partial<InterviewInput>,
  ): Observable<Interview> {
    return this.http
      .patch<InterviewResponse>(
        `${this.url(applicationId)}/${interviewId}`,
        input,
      )
      .pipe(map((res: InterviewResponse) => res.interview));
  }

  /** Calls it off and emails the applicant. */
  cancel(applicationId: number, interviewId: number): Observable<Interview> {
    return this.http
      .delete<InterviewResponse>(`${this.url(applicationId)}/${interviewId}`)
      .pipe(map((res: InterviewResponse) => res.interview));
  }

  private url(applicationId: number): string {
    return `${this.api}/${applicationId}/interviews`;
  }
}
