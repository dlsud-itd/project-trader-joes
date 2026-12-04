import { ApplicationRow, KanbanStage } from './applications.models';

/** Moving an applicant to these stages emails them (see the backend). */
export const EMAILED_STAGES: readonly KanbanStage[] = [
  KanbanStage.INTERVIEW,
  KanbanStage.OFFER,
  KanbanStage.REJECTED,
];

/** What the "are you sure" dialog says before a stage move. */
export type MoveConfirm = {
  title: string;
  body: string;
  /** Shown in a warning box: an accepted offer would be undone. */
  warning: string | null;
  confirmLabel: string;
  /** Red button for moves that are hard to take back. */
  isDanger: boolean;
};

type MoveRow = Pick<
  ApplicationRow,
  | 'full_name'
  | 'posting_title'
  | 'kanban_stage'
  | 'offer_response'
  | 'offer_responded_at'
>;

const SENT_RIGHT_AWAY =
  'The email goes out right away and can’t be taken back.';

/**
 * The confirm step for moving `row` to `stage`, or null when the move can
 * save straight away: it emails nobody and undoes no accepted offer.
 */
export function moveConfirm(
  row: MoveRow,
  stage: KanbanStage,
): MoveConfirm | null {
  if (stage === row.kanban_stage) return null;
  const name = row.full_name;
  const hasAccepted = row.kanban_stage === KanbanStage.HIRED;
  const warning = hasAccepted
    ? `${name} already accepted this offer${acceptedOn(row.offer_responded_at)}. ` +
      'Moving them out of Hired cancels their acceptance.'
    : null;
  const isEmailed =
    EMAILED_STAGES.includes(stage) ||
    stage === KanbanStage.DECLINED ||
    stage === KanbanStage.HIRED;
  if (!isEmailed && !warning) return null;

  switch (stage) {
    case KanbanStage.INTERVIEW:
      return {
        title: `Move ${name} to Interview?`,
        body: `${name} will be emailed that the team would like to interview them for ${row.posting_title}. ${SENT_RIGHT_AWAY}`,
        warning,
        confirmLabel: 'Move and email',
        isDanger: hasAccepted,
      };
    case KanbanStage.OFFER:
      return {
        title: `Make ${name} an offer?`,
        body: `${name} will be emailed an offer for ${row.posting_title}, and can accept or decline it from their applications page. ${SENT_RIGHT_AWAY}`,
        warning,
        confirmLabel: 'Send offer',
        isDanger: false,
      };
    case KanbanStage.HIRED:
      return {
        title: `Record that ${name} accepted?`,
        body: `Use this when ${name} accepted the offer for ${row.posting_title} by phone, email, or in person. ${name} gets an email confirming it, and the hiring team is told.`,
        warning,
        confirmLabel: 'Mark as hired',
        isDanger: false,
      };
    case KanbanStage.DECLINED:
      return {
        title: `Record that ${name} declined?`,
        body: `Use this when ${name} turned down the offer for ${row.posting_title} by phone, email, or in person. ${name} gets an email confirming it, and the hiring team is told.`,
        warning,
        confirmLabel: 'Mark as declined',
        isDanger: true,
      };
    case KanbanStage.REJECTED:
      return {
        title: `Reject ${name}?`,
        body: `${name} will be emailed that the team won’t move forward with their application for ${row.posting_title}. ${SENT_RIGHT_AWAY}`,
        warning,
        confirmLabel: 'Reject and email',
        isDanger: true,
      };
    default:
      return {
        title: `Move ${name} to ${stage}?`,
        body: `${name} won’t be emailed about this move.`,
        warning,
        confirmLabel: `Move to ${stage}`,
        isDanger: true,
      };
  }
}

function acceptedOn(at: string | null): string {
  if (!at) return '';
  const date = new Date(at);
  return Number.isNaN(date.getTime())
    ? ''
    : ` on ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}
