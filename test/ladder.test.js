import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockModel, CV, ADVERT } from './mock-llm.js';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'mboka-'));
process.env.STATE_BACKEND = 'file';
let m, climb, converse, store;
before(async () => {
  m = await mockModel();
  Object.assign(process.env, { LLM_API_KEY: 'k', LLM_BASE_URL: m.url, LLM_MODEL: 'mock', PLAN_ROUNDS: '2' });
  ({ climb, converse } = await import('../lib/ladder.js'));
  store = await import('../lib/store.js');
});
after(() => m.close());
beforeEach(async () => { m.reset(); await store.save(store.blank()); });

test('a good job is scored by the utility function, drafted, grounded and checked', async () => {
  const a = await climb(ADVERT, CV);
  assert.equal(a.pursue, true);
  assert.ok(a.fit >= 70 && a.breakdown.length === 5);
  assert.equal(a.penalty, 5); // one missing must-have
  assert.deepEqual(m.calls, ['SCREEN', 'WRITE', 'VERIFY']);
  assert.equal(a.unsupported.length, 0);
  assert.ok(a.claims.some(c => c.verdict === 'supported' && c.evidence));
  assert.deepEqual(a.checks.gaps, ['Kubernetes', 'ETL']); // real gaps are reported, never written into the CV
  assert.ok(!/Kubernetes/.test(a.cv));
  assert.equal(a.checks.coverage.hit.length, 3);
  assert.ok(a.usage.calls === 3 && a.usage.tokens === 450);
  assert.equal(a.trace.length, 4);
});

test('an invented achievement is caught by both guards and repaired by the plan', async () => {
  m.hallucinate = true;
  const a = await climb(ADVERT, CV);
  assert.ok(m.calls.includes('FIX'));
  assert.ok(!/73%|Acme/.test(a.cv), 'the invented claim must be gone');
  assert.equal(a.unsupported.length, 0);
  assert.equal(a.plan.length, 1);
  assert.match(a.trace.join('\n'), /Plan, round 1: remove 3 unsupported claims/); // the model's verdict plus the number and organisation guards
  assert.match(a.trace.join('\n'), /all checks pass after 1 fix round/);
});

test('quoted evidence that is not in the CV is rejected', async () => {
  m.lie = true; process.env.PLAN_ROUNDS = '0';
  const a = await climb(ADVERT, CV, 3);
  process.env.PLAN_ROUNDS = '2';
  assert.ok(a.stats.fabricated >= 1);
  assert.ok(a.unsupported.some(u => /quoted evidence is not in your documents/.test(u)));
});

test('the plan keeps the best version and stops when fixes do not help', async () => {
  m.hallucinate = true; m.fixDoesNothing = true;
  const a = await climb(ADVERT, CV);
  assert.equal(m.calls.filter(c => c === 'FIX').length, 2);
  assert.ok(a.unsupported.length > 0);
  assert.match(a.trace.join('\n'), /two rounds without improvement/);
  assert.match(a.trace.join('\n'), /still open: remove/);
});

test('a poor fit is screened out without spending a writing call', async () => {
  const a = await climb('Chef wanted for a busy kitchen. Cook meals.', CV);
  assert.equal(a.pursue, false);
  assert.match(a.skip, /below your minimum of 70/);
  assert.deepEqual(m.calls, ['SCREEN']);
});

test('adverts that ask for money, or have no requirements, are not pursued', async () => {
  const fee = await climb('Data Analyst. A registration fee of KES 500 applies.', CV);
  assert.match(fee.skip, /pay/);
  const bare = await climb('Data Analyst title only', CV);
  assert.match(bare.skip, /no written requirements/);
  assert.equal(bare.fit, 0);
});

test('an expired deadline stops the draft', async () => {
  const a = await climb(ADVERT.replace('31 December 2027', '10 December 2026'), CV);
  assert.match(a.skip, /deadline passed on 2026-12-10/);
  assert.ok(!m.calls.includes('WRITE'));
});

test('your weights and minimum fit change the decision', async () => {
  await store.update(s => { s.profile.minFit = 95; });
  const a = await climb(ADVERT, CV);
  assert.equal(a.pursue, false);
  assert.match(a.skip, /below your minimum of 95/);
});

test('levels stop where they should', async () => {
  assert.deepEqual((await climb(ADVERT, CV, 1)).trace.length, 1);
  m.reset(); await climb(ADVERT, CV, 2); assert.ok(!m.calls.includes('VERIFY'));
  m.reset(); const l3 = await climb(ADVERT, CV, 3); assert.ok(l3.claims && !l3.checks);
  m.reset(); const l4 = await climb(ADVERT, CV, 4); assert.ok(l4.checks && !l4.plan);
});

test('standing rules and writing samples reach the writing prompt, but samples are not treated as facts', async () => {
  await store.update(s => { s.style.push('Keep letters under 200 words'); s.docs.push({ id: 'x', kind: 'letter', name: 'old.txt', text: 'Dear Sir, I write with enthusiasm.', added: '2026-12-01' }); });
  await climb(ADVERT, CV, 1);
  const w = m.seen.find(s => s.task === 'WRITE').user;
  assert.match(w, /Keep letters under 200 words/);
  assert.match(w, /writing_samples/);
  const prompt = m.seen.find(s => s.task === 'WRITE').messages[0].content;
  assert.match(prompt, /Selected Projects/);
});

test('converse: revises only what was asked, refuses what the CV cannot support, and re-grounds', async () => {
  const first = await climb(ADVERT, CV);
  m.reset();
  const r = await converse({ source: ADVERT, master: CV, prev: first, feedback: 'make the letter shorter', history: [] });
  assert.deepEqual(r.changes, ['shortened the letter']);
  assert.ok(r.cover_letter.length < first.cover_letter.length);
  assert.ok(m.calls.includes('VERIFY')); // every revision is checked again
  m.reset();
  const k = await converse({ source: ADVERT, master: CV, prev: r, feedback: 'add Kubernetes experience', history: [{ feedback: 'make the letter shorter', changes: r.changes, refused: [] }] });
  assert.deepEqual(k.refused, ['Kubernetes is not in your CV']);
  assert.ok(!/Kubernetes/.test(k.cv));
  const turns = m.seen.find(s => s.task === 'REVISE').messages;
  assert.equal(turns.length, 4); // system, earlier user turn, earlier assistant turn, this turn
});
