import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph, HeadingLevel } from 'docx';

export const COLS = ['Key', 'Date', 'Company', 'Title', 'Fit', 'ATS %', 'Method', 'Email', 'Phone', 'Link', 'Deadline', 'Extra requirements', 'Status', 'Notes', 'Source'];
const RUN_COLS = ['Date', 'Source', 'Reached', 'Fetched', 'Matched', 'New'];
export const STATUSES = ['Drafted', 'Applied', 'Manual action', 'Reject', 'Interview 1', 'Interview 2', 'Got the job'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function loadTracker(buffers) {
  const rows = new Map(), seen = new Set(), runs = new Map();
  for (const buf of buffers || []) { // oldest first, so later edits win
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    for (const ws of wb.worksheets) {
      if (['Sources', 'Seen'].includes(ws.name) || ws.getRow(1).getCell(1).text !== 'Key') continue;
      ws.eachRow((r, n) => {
        if (n === 1) return;
        const o = Object.fromEntries(COLS.map((c, i) => [c, r.getCell(i + 1).text]));
        if (o.Key) rows.set(o.Key, o);
      });
    }
    wb.getWorksheet('Sources')?.eachRow((r, n) => {
      if (n === 1) return;
      const o = Object.fromEntries(RUN_COLS.map((c, i) => [c, r.getCell(i + 1).text]));
      runs.set(`${o.Date}|${o.Source}`, o);
    });
    wb.getWorksheet('Seen')?.eachRow(r => seen.add(r.getCell(1).text));
  }
  return { rows, seen, runs };
}

function dateSheetName(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) {
    throw new Error(`Invalid tracker date: ${value}`);
  }
  const [year, month, day] = match.slice(1).map(Number);
  const checked = new Date(Date.UTC(year, month - 1, day));
  if (checked.getUTCFullYear() !== year || checked.getUTCMonth() !== month - 1 || checked.getUTCDate() !== day) {
    throw new Error(`Invalid tracker date: ${value}`);
  }
  return `${MONTHS[month - 1]}-${day}-${year}`;
}

export async function saveTracker({ rows, seen, runs = new Map() }) {
  const wb = new ExcelJS.Workbook();
  const days = new Map();
  for (const o of rows.values()) {
    dateSheetName(o.Date);
    if (!days.has(o.Date)) days.set(o.Date, []);
    days.get(o.Date).push(o);
  }
  for (const [date, dayRows] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    const sheet = dateSheetName(date);
    const ws = wb.addWorksheet(sheet, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = COLS.map(c => ({ header: c, width: c === 'Key' ? 34 : c === 'Link' || c === 'Notes' ? 36 : 18 }));
    ws.getRow(1).font = { bold: true };
    for (const o of dayRows) {
      const r = ws.addRow(COLS.map(c => o[c] ?? ''));
      r.getCell(COLS.indexOf('Status') + 1).dataValidation = { type: 'list', formulae: [`"${STATUSES.join(',')}"`] };
    }
  }
  const log = wb.addWorksheet('Sources');
  log.columns = RUN_COLS.map(c => ({ header: c, width: 20 }));
  for (const o of runs.values()) log.addRow(RUN_COLS.map(c => o[c]));
  const s = wb.addWorksheet('Seen', { state: 'hidden' });
  [...seen].forEach(id => s.addRow([id]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function toDocx(text) {
  const children = text.split('\n').map(l =>
    l.startsWith('## ') ? new Paragraph({ text: l.slice(3), heading: HeadingLevel.HEADING_2 })
    : l.startsWith('- ') ? new Paragraph({ text: l.slice(2), bullet: { level: 0 } })
    : new Paragraph(l));
  return Packer.toBuffer(new Document({ styles: { default: { document: { run: { font: 'Arial', size: 21 } } } }, sections: [{ children }] }));
}
