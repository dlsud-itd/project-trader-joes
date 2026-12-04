import { KanbanStage } from '../applications/applications.models';

/** How the applicant joins. Values match the API. */
export enum InterviewMode {
  IN_PERSON = 'in_person',
  ONLINE = 'online',
}

export const INTERVIEW_MODE_LABELS: Record<InterviewMode, string> = {
  [InterviewMode.IN_PERSON]: 'In person',
  [InterviewMode.ONLINE]: 'Online',
};

/** Lengths offered in the form, in minutes. */
export const INTERVIEW_LENGTHS = [30, 45, 60, 90, 120] as const;

/** Same limit as the API. */
export const INTERVIEW_NOTES_MAX = 1000;

/** An interview as staff see it (GET /api/applications/:id/interviews). */
export type Interview = {
  id: number;
  application_id: number;
  scheduled_at: string;
  duration_minutes: number;
  mode: InterviewMode;
  location: string | null;
  meeting_url: string | null;
  notes: string | null;
  sequence: number;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
};

/** An interview as the applicant sees it, on My applications. */
export type ApplicantInterview = Pick<
  Interview,
  | 'id'
  | 'scheduled_at'
  | 'duration_minutes'
  | 'mode'
  | 'location'
  | 'meeting_url'
  | 'notes'
>;

export type InterviewInput = {
  scheduled_at: string;
  duration_minutes: number;
  mode: InterviewMode;
  location: string | null;
  meeting_url: string | null;
  notes: string | null;
  /** Book it even if it overlaps another interview (after "Book anyway"). */
  allow_overlap?: boolean;
};

export type ScheduleInterviewResponse = {
  message: string;
  interview: Interview;
  kanban_stage: KanbanStage;
};

export type InterviewResponse = { message: string; interview: Interview };
