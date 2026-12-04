import { zip } from './zip.js';

/**
 * A one-sheet Excel (.xlsx) file with a styled, frozen header row, column
 * widths, and filter buttons. Text is written as inline strings, so nothing
 * an applicant typed can ever run as a formula.
 */

/** Cell looks, matching the <cellXfs> list in STYLES below. */
export const CellStyle = {
  plain: 0,
  header: 1,
  date: 2,
  time: 3,
  wrap: 4,
  good: 5,
  bad: 6,
  warn: 7,
  info: 8,
} as const;
export type CellStyle = (typeof CellStyle)[keyof typeof CellStyle];

export type Cell =
  | null
  | string
  | { text: string; style: CellStyle }
  /** A date or time as an Excel serial number (days since 1899-12-30). */
  | { serial: number; style: CellStyle };

export type Sheet = {
  name: string;
  columns: { header: string; width: number }[];
  rows: Cell[][];
};

export function xlsx(sheet: Sheet): Buffer {
  const file = (name: string, xml: string) => ({
    name,
    data: Buffer.from(XML_HEAD + xml, 'utf8'),
  });
  return zip([
    file('[Content_Types].xml', CONTENT_TYPES),
    file('_rels/.rels', ROOT_RELS),
    file('xl/workbook.xml', workbook(sheet.name)),
    file('xl/_rels/workbook.xml.rels', WORKBOOK_RELS),
    file('xl/styles.xml', STYLES),
    file('xl/worksheets/sheet1.xml', worksheet(sheet)),
  ]);
}

/** Excel's serial number for a wall-clock time `offsetHours` from UTC. */
export function excelSerial(at: Date, offsetHours: number): number {
  return (at.getTime() + offsetHours * 3_600_000) / 86_400_000 + 25_569;
}

/** Column letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** Escapes XML and drops control characters XML can't hold. */
export function xmlText(text: string): string {
  return (
    text
      // Removes control characters on purpose: XML can't hold them.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/\p{Noncharacter_Code_Point}/gu, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

function cellXml(cell: Cell, ref: string, style: CellStyle): string {
  if (cell === null || cell === '') return '';
  if (typeof cell === 'string') cell = { text: cell, style };
  if ('serial' in cell) {
    return `<c r="${ref}" s="${cell.style}"><v>${cell.serial}</v></c>`;
  }
  return (
    `<c r="${ref}" s="${cell.style}" t="inlineStr">` +
    `<is><t xml:space="preserve">${xmlText(cell.text)}</t></is></c>`
  );
}

function worksheet({ columns, rows }: Sheet): string {
  const last = columnName(columns.length - 1);
  const header = columns.map((c, i) =>
    cellXml(
      { text: c.header, style: CellStyle.header },
      `${columnName(i)}1`,
      0,
    ),
  );
  const body = rows.map((cells, r) => {
    const n = r + 2;
    const xml = cells
      .map((c, i) => cellXml(c, `${columnName(i)}${n}`, CellStyle.wrap))
      .join('');
    return `<row r="${n}">${xml}</row>`;
  });
  const cols = columns
    .map(
      (c, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`,
    )
    .join('');
  return (
    `<worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
    `<dimension ref="A1:${last}${rows.length + 1}"/>` +
    '<sheetViews><sheetView workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="18"/>' +
    `<cols>${cols}</cols>` +
    `<sheetData><row r="1" ht="24" customHeight="1">${header.join('')}</row>` +
    `${body.join('')}</sheetData>` +
    `<autoFilter ref="A1:${last}${rows.length + 1}"/>` +
    '</worksheet>'
  );
}

function workbook(sheetName: string): string {
  // Sheet names: up to 31 characters, none of : \ / ? * [ ]
  const name = xmlText(sheetName.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31));
  return (
    `<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
    `<sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>'
  );
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS =
  'http://schemas.openxmlformats.org/package/2006/relationships';

const CONTENT_TYPES =
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  '</Types>';

const ROOT_RELS =
  `<Relationships xmlns="${PKG_REL_NS}">` +
  `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/>` +
  '</Relationships>';

const WORKBOOK_RELS =
  `<Relationships xmlns="${PKG_REL_NS}">` +
  `<Relationship Id="rId1" Type="${REL_NS}/worksheet" Target="worksheets/sheet1.xml"/>` +
  `<Relationship Id="rId2" Type="${REL_NS}/styles" Target="styles.xml"/>` +
  '</Relationships>';

/** A soft fill with dark text, for the coloured "What" cells. */
const tint = (fg: string) =>
  `<fill><patternFill patternType="solid"><fgColor rgb="FF${fg}"/></patternFill></fill>`;

const top = '<alignment vertical="top"/>';
const STYLES =
  `<styleSheet xmlns="${MAIN_NS}">` +
  '<numFmts count="2">' +
  '<numFmt numFmtId="164" formatCode="mmm d, yyyy"/>' +
  '<numFmt numFmtId="165" formatCode="h:mm AM/PM"/>' +
  '</numFmts>' +
  '<fonts count="6">' +
  '<font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><sz val="11"/><color rgb="FF1F8A4C"/><name val="Calibri"/></font>' +
  '<font><sz val="11"/><color rgb="FFC62F3B"/><name val="Calibri"/></font>' +
  '<font><sz val="11"/><color rgb="FFC26A0A"/><name val="Calibri"/></font>' +
  '<font><sz val="11"/><color rgb="FF1D6FB8"/><name val="Calibri"/></font>' +
  '</fonts>' +
  '<fills count="7">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  tint('5B2EE5') +
  tint('E3F5EA') +
  tint('FDEAEB') +
  tint('FDF1E1') +
  tint('E4F0FB') +
  '</fills>' +
  '<borders count="2"><border/>' +
  '<border><bottom style="thin"><color rgb="FFECEAF4"/></bottom></border>' +
  '</borders>' +
  '<cellStyleXfs count="1"><xf/></cellStyleXfs>' +
  '<cellXfs count="9">' +
  // plain
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1">${top}</xf>` +
  // header
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
  // date, time
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf>` +
  `<xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf>` +
  // wrap
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  // good, bad, warn, info
  [
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 6],
  ]
    .map(
      ([font, fill]) =>
        `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${top}</xf>`,
    )
    .join('') +
  '</cellXfs>' +
  '</styleSheet>';
