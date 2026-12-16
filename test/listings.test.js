import test from 'node:test';
import assert from 'node:assert/strict';
import { mockModel, CV, ADVERT } from './mock-llm.js';
import { scoreListings } from '../lib/listings.js';

test('AI-scored listings include ATS keyword coverage from the preferred CV', async () => {
  const model = await mockModel();
  Object.assign(process.env, { LLM_API_KEY: 'k', LLM_BASE_URL: model.url, LLM_MODEL: 'mock' });
  try {
    const jobs = [
      { id: 'https://jobs.example/one', title: 'Data Analyst', source: 'board', text: ADVERT },
      { id: 'https://jobs.example/two', title: 'Reporting Analyst', source: 'email', text: ADVERT }
    ];
    const { rows, assessmentBatches } = await scoreListings(jobs, CV);
    assert.equal(assessmentBatches, 1);
    assert.deepEqual(model.calls, ['ASSESS_LISTINGS']);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].ats, 75);
    assert.equal(rows[0].fit, 82);
    assert.equal(rows[0].url, jobs[0].id);
    assert.deepEqual(rows[0].missing, ['Kubernetes']);
    assert.equal(rows[1].source, 'email');
  } finally {
    model.close();
  }
});

test('listing assessment falls back to keyword-only scoring when providers are rate-limited', async () => {
  const model = await mockModel();
  const keys = ['LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL', 'GEMINI_API_KEY', 'GROQ_API_KEY'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, { LLM_API_KEY: 'k', LLM_BASE_URL: model.url, LLM_MODEL: 'mock', GEMINI_API_KEY: '', GROQ_API_KEY: '' });
  model.failAssessments = true;
  try {
    const { rows } = await scoreListings([{ id: 'https://jobs.example/one', title: 'Data Analyst', source: 'board', text: ADVERT }], CV);
    assert.equal(rows[0].method, 'Keyword fallback');
    assert.ok(rows[0].ats > 0 && rows[0].ats < 100);
    assert.ok(rows[0].keywords.includes('power bi'));
    assert.ok(rows[0].missing.includes('kubernetes'));
    assert.match(rows[0].fallbackReason, /429.*Rate limit/);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    model.close();
  }
});
