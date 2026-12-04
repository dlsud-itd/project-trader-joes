import { Component, computed, input } from '@angular/core';
import {
  ApplicantInterview,
  InterviewMode,
  interviewSummary,
} from '../../core/interviews';

/**
 * "Interview: Tue, Dec 9 · 2:00 PM · Online", with the meeting link or the
 * address, for the applicant's card and role page.
 */
@Component({
  selector: 'app-interview-note',
  templateUrl: './interview-note.html',
  styleUrl: './interview-note.scss',
})
export class InterviewNote {
  readonly interview = input.required<ApplicantInterview>();

  protected readonly summary = computed(() =>
    interviewSummary(this.interview()),
  );
  protected readonly isOnline = computed(
    () => this.interview().mode === InterviewMode.ONLINE,
  );
}
