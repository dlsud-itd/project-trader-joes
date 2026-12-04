import {
  type Cell,
  CellStyle,
  excelSerial,
  xlsx,
} from '../common/xlsx/xlsx.js';
import type { ApplicationEventType } from '../database/schema.js';
import type { ActivityRow } from './activity.service.js';

/** The same names the Activity log page uses in its "What" filter. */
export const ACTIVITY_LABELS: Record<ApplicationEventType, string> = {
  applied: 'Applied',
  stage_changed: 'Stage move',
  interview_scheduled: 'Interview scheduled',
  interview_rescheduled: 'Interview rescheduled',
  interview_cancelled: 'Interview cancelled',
  offer_recommended: 'Offer recommended',
  recommendation_withdrawn: 'Recommendation withdrawn',
  recommendation_approved: 'Recommendation approved',
  recommendation_not_approved: 'Recommendation not approved',
  offer_accepted: 'Offer accepted',
  offer_declined: 'Offer declined',
  applicant_message: 'Applicant message',
};

/** Manila is UTC+8 all year (no daylight saving). */
const PH_OFFSET_HOURS = 8;

const COLUMNS = [
  { header: 'Date', width: 14 },
  { header: 'Time (PH)', width: 11 },
  { header: 'Who', width: 22 },
  { header: 'What', width: 26 },
  { header: 'From stage', width: 13 },
  { header: 'To stage', width: 13 },
  { header: 'Applicant', width: 24 },
  { header: 'Posting', width: 26 },
  { header: 'Details', width: 60 },
];

/**
 * The colour of the "What" cell, like the icons on the Activity log page:
 * green for good outcomes, red for bad ones, amber for offers waiting on a
 * decision, blue for interviews and messages.
 */
export function toneOf(row: Pick<ActivityRow, 'type' | 'to_stage'>): CellStyle {
  switch (row.type) {
    case 'stage_changed':
      if (row.to_stage === 'Rejected' || row.to_stage === 'Declined') {
        return CellStyle.bad;
      }
      return row.to_stage === 'Offer' || row.to_stage === 'Hired'
        ? CellStyle.good
        : CellStyle.plain;
    case 'offer_accepted':
    case 'recommendation_approved':
      return CellStyle.good;
    case 'offer_declined':
    case 'recommendation_not_approved':
    case 'interview_cancelled':
      return CellStyle.bad;
    case 'offer_recommended':
    case 'recommendation_withdrawn':
      return CellStyle.warn;
    case 'interview_scheduled':
    case 'interview_rescheduled':
    case 'applicant_message':
      return CellStyle.info;
    default:
      return CellStyle.plain;
  }
}

/** One spreadsheet row per event; dates and times are real Excel values. */
export function toCells(row: ActivityRow): Cell[] {
  const serial = excelSerial(row.created_at, PH_OFFSET_HOURS);
  const day = Math.floor(serial);
  return [
    { serial: day, style: CellStyle.date },
    { serial: serial - day, style: CellStyle.time },
    row.actor_name ?? (row.actor_id === null ? 'System' : null),
    { text: ACTIVITY_LABELS[row.type], style: toneOf(row) },
    row.from_stage,
    row.to_stage,
    row.applicant_name,
    row.posting_title,
    row.detail,
  ];
}

/** The activity log as a formatted Excel file, newest first. */
export function activityWorkbook(rows: readonly ActivityRow[]): Buffer {
  return xlsx({
    name: 'Activity log',
    columns: COLUMNS,
    rows: rows.map(toCells),
  });
}

export const XLSX_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** e.g. "activity-log-2026-12-03.xlsx", dated today in PH time. */
export function exportFileName(now: Date): string {
  return `activity-log-${dayFormat.format(now)}.xlsx`;
}
