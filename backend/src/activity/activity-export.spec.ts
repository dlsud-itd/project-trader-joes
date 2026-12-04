import { unzip } from '../common/xlsx/unzip.js';
import { CellStyle } from '../common/xlsx/xlsx.js';
import type { ActivityRow } from './activity.service.js';
import {
  activityWorkbook,
  exportFileName,
  toCells,
  toneOf,
} from './activity-export.js';

const ROW: ActivityRow = {
  id: 9,
  type: 'stage_changed',
  actor_id: 1,
  actor_name: 'Maria Santos',
  from_stage: 'Screening',
  to_stage: 'Rejected',
  detail: 'Reason: Position filled. Applicant emailed.',
  // 11:08 PM on Dec 3 in Manila.
  created_at: new Date('2026-12-03T15:08:00Z'),
  application_id: 15,
  applicant_name: 'Peñaflor, Ana',
  posting_id: 2,
  posting_title: 'Web Developer',
};

describe('activity export', () => {
  it('gives one row per event, with the date and time in PH time', () => {
    const [date, time, ...rest] = toCells(ROW);
    expect(date).toEqual({ serial: 46359, style: CellStyle.date });
    expect(time).toMatchObject({ style: CellStyle.time });
    expect(rest).toEqual([
      'Maria Santos',
      { text: 'Stage move', style: CellStyle.bad },
      'Screening',
      'Rejected',
      'Peñaflor, Ana',
      'Web Developer',
      'Reason: Position filled. Applicant emailed.',
    ]);
  });

  it('says System when no one did it', () => {
    expect(toCells({ ...ROW, actor_id: null, actor_name: null })[2]).toBe(
      'System',
    );
  });

  it('colours outcomes like the Activity log page', () => {
    expect(toneOf({ type: 'stage_changed', to_stage: 'Offer' })).toBe(
      CellStyle.good,
    );
    expect(toneOf({ type: 'stage_changed', to_stage: 'Interview' })).toBe(
      CellStyle.plain,
    );
    expect(toneOf({ type: 'offer_recommended', to_stage: null })).toBe(
      CellStyle.warn,
    );
  });

  it('makes an Excel file with the headers and names intact', () => {
    const sheet = unzip(activityWorkbook([ROW])).get(
      'xl/worksheets/sheet1.xml',
    )!;
    expect(sheet).toContain('Time (PH)');
    expect(sheet).toContain('Peñaflor, Ana');
  });

  it('names the file after today in PH time', () => {
    expect(exportFileName(new Date('2026-12-03T17:00:00Z'))).toBe(
      'activity-log-2026-12-04.xlsx',
    );
  });
});
