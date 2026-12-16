import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { COLS, loadTracker, saveTracker } from '../lib/files.js';

test('tracker migrates the legacy Jobs sheet and accumulates dated worksheets', async () => {
  const legacy = new ExcelJS.Workbook();
  const jobs = legacy.addWorksheet('Jobs');
  jobs.columns = COLS.map(header => ({ header }));
  const first = {
    Key: 'acme|analyst', Date: '2026-12-16', Company: 'Acme', Title: 'Analyst', Fit: 80,
    'ATS %': 75, Method: 'email', Email: '', Phone: '', Link: 'https://jobs.example/1',
    Deadline: '', 'Extra requirements': '', Status: 'Drafted', Notes: '', Source: 'board'
  };
  jobs.addRow(COLS.map(column => first[column] ?? ''));
  legacy.addWorksheet('Seen', { state: 'hidden' }).addRow(['listing-1']);
  const legacyBuffer = Buffer.from(await legacy.xlsx.writeBuffer());

  const db = await loadTracker([legacyBuffer]);
  assert.equal(db.rows.get(first.Key).Title, 'Analyst');
  assert.ok(db.seen.has('listing-1'));
  db.rows.set('acme|manager', {
    ...first, Key: 'acme|manager', Date: '2026-12-17', Title: 'Manager', Link: 'https://jobs.example/2'
  });
  db.rows.set('https://jobs.example/3', {
    ...first, Key: 'https://jobs.example/3', Link: 'https://jobs.example/3'
  });

  const currentBuffer = await saveTracker(db);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(currentBuffer);
  assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ['Dec-16-2026', 'Dec-17-2026', 'Sources', 'Seen']);
  assert.equal(workbook.getWorksheet('Dec-16-2026').rowCount, 3);
  assert.equal(workbook.getWorksheet('Dec-16-2026').getCell(2, COLS.indexOf('Status') + 1).value, 'Drafted');
  assert.equal(workbook.getWorksheet('Dec-16-2026').getCell(2, COLS.indexOf('Status') + 1).dataValidation.type, 'list');

  workbook.getWorksheet('Dec-16-2026').getCell(2, COLS.indexOf('Status') + 1).value = 'Applied';
  const editedBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const merged = await loadTracker([currentBuffer, editedBuffer]);
  assert.equal(merged.rows.get(first.Key).Status, 'Applied');
  assert.equal(merged.rows.get('acme|manager').Date, '2026-12-17');
});
