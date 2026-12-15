import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph, HeadingLevel } from 'docx';

export const COLS = ['Key', 'Date', 'Company', 'Title', 'Fit', 'ATS %', 'Method', 'Email', 'Phone', 'Link', 'Deadline', 'Extra requirements', 'Status', 'Notes', 'Source'];
const RUN_COLS = ['Date', 'Source', 'Reached', 'Fetched', 'Matched', 'New'];
export const STATUSES = ['Drafted', 'Applied', 'Manual action', 'Reject', 'Interview 1', 'Interview 2', 'Got the job'];

export async function loadTracker(buffers) {
  const rows = new Map(), seen = new Set(), runs = new Map();
  for (const buf of buffers) { // oldest first, so later edits win
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    wb.getWorksheet('Jobs')?.eachRow((r, n) => {
      if (n === 1) return;
      const o = Object.fromEntries(COLS.map((c, i) => [c, r.getCell(i + 1).text]));
      if (o.Key) rows.set(o.Key, o);
    });
    wb.getWorksheet('Sources')?.eachRow((r, n) => {
      if (n === 1) return;
      const o = Object.fromEntries(RUN_COLS.map((c, i) => [c, r.getCell(i + 1).text]));
      runs.set(`${o.Date}|${o.Source}`, o);
    });
    wb.getWorksheet('Seen')?.eachRow(r => seen.add(r.getCell(1).text));
  }
  return { rows, seen, runs };
}

export async function saveTracker({ rows, seen, runs = new Map() }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Jobs', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLS.map(c => ({ header: c, width: c === 'Key' ? 8 : 18 }));
  ws.getRow(1).font = { bold: true };
  for (const o of rows.values()) {
    const r = ws.addRow(COLS.map(c => o[c] ?? ''));
    r.getCell(COLS.indexOf('Status') + 1).dataValidation = { type: 'list', formulae: [`"${STATUSES.join(',')}"`] };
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
