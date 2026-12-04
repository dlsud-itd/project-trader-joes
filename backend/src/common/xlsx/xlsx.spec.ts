import { unzip } from './unzip.js';
import { CellStyle, columnName, excelSerial, xlsx, xmlText } from './xlsx.js';

describe('xlsx', () => {
  const file = xlsx({
    name: 'Activity log',
    columns: [
      { header: 'When', width: 12 },
      { header: 'Note', width: 30 },
    ],
    rows: [
      [{ serial: 46359, style: CellStyle.date }, '=1+1 <b>&'],
      [null, { text: 'Rejected', style: CellStyle.bad }],
    ],
  });
  const parts = unzip(file);
  const sheet = parts.get('xl/worksheets/sheet1.xml')!;

  it('has every part Excel needs', () => {
    expect([...parts.keys()].sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(parts.get('xl/workbook.xml')).toContain('name="Activity log"');
  });

  it('styles and freezes the header, with filters and widths', () => {
    expect(sheet).toContain('<c r="A1" s="1" t="inlineStr">');
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:B3"/>');
    expect(sheet).toContain('width="30"');
  });

  it('writes text as text, so formulas never run', () => {
    expect(sheet).toContain('<t xml:space="preserve">=1+1 &lt;b&gt;&amp;</t>');
    expect(sheet).not.toContain('<f>');
  });

  it('writes dates as numbers and skips empty cells', () => {
    expect(sheet).toContain('<c r="A2" s="2"><v>46359</v></c>');
    expect(sheet).not.toContain('r="A3"');
    expect(sheet).toContain('<c r="B3" s="6" t="inlineStr">');
  });
});

describe('xlsx helpers', () => {
  it('names columns like Excel', () => {
    expect([0, 25, 26, 27, 701].map(columnName)).toEqual([
      'A',
      'Z',
      'AA',
      'AB',
      'ZZ',
    ]);
  });

  it('turns a time into an Excel serial in a given time zone', () => {
    // 11:08 PM on Dec 3, 2026 in Manila.
    const serial = excelSerial(new Date('2026-12-03T15:08:00Z'), 8);
    expect(Math.floor(serial)).toBe(46359);
    expect(Math.round((serial % 1) * 1440)).toBe(23 * 60 + 8);
  });

  it('drops characters XML cannot hold', () => {
    expect(xmlText('a\u0001b"')).toBe('ab&quot;');
  });
});
