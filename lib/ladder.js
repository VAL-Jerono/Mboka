// The ladder. Each rung adds one ability, and each rung is its own module so it can be read and improved alone:
//   1 Generate: this file + prompts.js + utility.js     4 Use tools: tools.js, retrieve.js
//   2 Converse: this file (converse)                    5 Plan: plan.js
//   3 Ground: ground.js                                 6 Act: act.js
import { ask, shape, snapshot, since } from './ai.js';
import { SCREEN, WRITE, REVISE } from './prompts.js';
import { utility } from './utility.js';
import { pack } from './retrieve.js';
import { ground } from './ground.js';
import { plan } from './plan.js';
import { runChecks, describeChecks, keywordCoverage, splitGaps, scamCheck, injectionCheck, deadlineInfo, tidy } from './tools.js';
import { context } from './store.js';

export const coverage = (cv, words = []) => keywordCoverage(cv, words).pct; // kept for older callers
const BUDGET = () => +process.env.CONTEXT_CHARS || 20000;
const list = v => (Array.isArray(v) ? v : []).map(String).filter(Boolean);

// ---- Level 1: Generate. Two calls: read and score first, write only if the job is worth it. ----
async function generate(source, master, ctx, trace) {
  const cv = pack(master, source, BUDGET());
  const input = `<targets>${JSON.stringify(ctx.targets)}</targets>\n<source>\n${source}\n</source>\n<cv>\n${cv}\n</cv>`;
  const s = await ask(SCREEN, input, { temperature: 0.1, check: shape({ requirements_written: 'boolean', scores: 'object', keywords: 'array' }) });
  const must = list(s.must_haves_missing), u = utility(s.scores, ctx.prefs.weights, must);
  const scam = scamCheck(source, { email: s.apply_email }), when = deadlineInfo(s.deadline), min = ctx.prefs.minFit;
  const skip = !s.requirements_written ? 'The advert has no written requirements'
    : scam.pay || s.pay_to_apply ? 'The advert asks applicants to pay'
    : when?.expired ? `The deadline passed on ${when.iso}`
    : u.fit < min ? `Fit ${u.fit} is below your minimum of ${min}` : '';
  const a = { ...s, extras: list(s.extras), keywords: list(s.keywords), must_haves_missing: must, fit: s.requirements_written ? u.fit : 0, minFit: min,
    breakdown: u.breakdown, penalty: u.penalty, flags: [...scam.flags, ...injectionCheck(source)], deadlineInfo: when, skip, unsupported: [] };
  const scoreLine = u.breakdown.map(b => `${b.label.toLowerCase()} ${b.score}`).join(', ');
  if (skip) { trace.push(`1 Generate: fit ${a.fit} (${scoreLine}). Not drafting: ${skip}`); return a; }

  const { addable, gaps } = splitGaps(a.keywords, master);
  const facts = { company: s.company, title: s.title, method: s.method, deadline: s.deadline, extras: a.extras, use_keywords: addable, skill_gaps: gaps, reasons: s.reasons, standing_preferences: ctx.style };
  const samples = ctx.samples.length ? `\n<writing_samples>\n${ctx.samples.join('\n---\n')}\n</writing_samples>` : '';
  const w = await ask(WRITE, `${input}\n<job_facts>${JSON.stringify(facts)}</job_facts>${samples}`, { temperature: 0.5, check: shape({ cv: 'string', cover_letter: 'string' }) });
  Object.assign(a, { cv: tidy(w.cv), cover_letter: tidy(w.cover_letter), subject: w.subject || '' });
  trace.push(`1 Generate: fit ${a.fit} (${scoreLine}). Drafted a CV and cover letter${ctx.style.length ? `, following ${ctx.style.length} standing rule${ctx.style.length > 1 ? 's' : ''}` : ''}`);
  return a;
}

// ---- Level 2: Converse. A revision that changes only what you asked, with the earlier turns as context. ----
async function applyFeedback(a, { feedback, history = [] }, master, source, trace) {
  const turns = history.slice(-6).flatMap(h => [{ role: 'user', content: String(h.feedback || '') }, { role: 'assistant', content: JSON.stringify({ changes: h.changes || [], refused: h.refused || [] }) }]);
  const r = await ask(REVISE, `<feedback>${feedback}</feedback>\n<draft>${JSON.stringify({ subject: a.subject, cover_letter: a.cover_letter, cv: a.cv })}</draft>\n<cv>\n${pack(master, `${feedback} ${source}`, BUDGET())}\n</cv>`,
    { history: turns, temperature: 0.3, check: shape({ cv: 'string', cover_letter: 'string' }) });
  Object.assign(a, { cv: tidy(r.cv) || a.cv, cover_letter: tidy(r.cover_letter) || a.cover_letter, subject: r.subject || a.subject, changes: list(r.changes), refused: list(r.refused) });
  trace.push(`2 Converse: ${a.changes.length} change${a.changes.length === 1 ? '' : 's'} from your feedback${a.refused.length ? `; ${a.refused.length} request${a.refused.length === 1 ? '' : 's'} refused because the CV cannot support ${a.refused.length === 1 ? 'it' : 'them'}` : ''}`);
}

// ---- Levels 3 to 5: check, measure, repair. Also runs after every revision, so a revision cannot slip in a false claim. ----
async function assess(a, source, master, level, trace) {
  const run = async x => {
    const g = await ground({ cv: x.cv, letter: x.cover_letter, master, source });
    Object.assign(x, { unsupported: g.unsupported, claims: g.claims, stats: g.stats });
    if (level >= 4) { x.checks = runChecks({ cv: x.cv, letter: x.cover_letter, keywords: x.keywords, master, deadline: x.deadline }); x.ats = x.checks.coverage.pct; }
  };
  await run(a);
  const st = a.stats;
  trace.push(`3 Ground: ${st.supported} of ${st.claims - st.notClaims} claims backed by your documents, ${a.unsupported.length} to check${st.fabricated ? ` (${st.fabricated} quoted evidence did not exist, so those claims were rejected)` : ''}`);
  if (level < 4) return;
  trace.push(`4 Use tools: ${describeChecks(a.checks)}`);
  if (level < 5) return;
  await plan({ a, master, trace, assess: run });
}

const finish = (a, trace, t0) => ({ ...a, cv: tidy(a.cv), cover_letter: tidy(a.cover_letter), trace, usage: since(t0), pursue: !a.skip && !!a.cv });

export async function climb(source, master, level = 5, revision) {
  const trace = [], t0 = snapshot(), ctx = await context();
  const a = await generate(source, master, ctx, trace);
  if (a.skip || !a.cv) return finish(a, trace, t0);
  if (revision?.feedback && level >= 2) await applyFeedback(a, revision, master, source, trace);
  if (level >= 3) await assess(a, source, master, level, trace);
  return finish(a, trace, t0);
}

// Continue a conversation about a draft that already exists (the Try a job page). `prev` is the last result, with any hand edits.
export async function converse({ source, master, prev, feedback, history = [], level = 5 }) {
  const trace = [], t0 = snapshot();
  const a = { ...prev, unsupported: prev.unsupported || [] };
  delete a.trace; delete a.usage; delete a.plan;
  await applyFeedback(a, { feedback, history }, master, source, trace);
  if (level >= 3) await assess(a, source, master, level, trace);
  return finish(a, trace, t0);
}
