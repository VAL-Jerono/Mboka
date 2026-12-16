// Level 5: plan. Look at the scorecard, decide what to fix, fix only that, check again, and stop on a rule.
// Three things make this a plan rather than a retry: the fix list comes from measured problems, the loop has a budget
// and a stopping rule, and the best version seen is kept, so a bad round can never make the result worse.
import { ask, shape } from './ai.js';
import { FIX } from './prompts.js';
import { pack } from './retrieve.js';
import { tidy } from './tools.js';

const TARGET = 70; // keyword coverage worth reaching, counting only keywords your documents support

export function problemsOf(a) {
  const c = a.checks, p = {};
  if (a.unsupported?.length) p.remove_claims = a.unsupported;
  if (c.addable.length && c.coverage.pct < TARGET) p.add_keywords = c.addable;
  if (c.length.issues.length) p.trim = c.length.issues;
  if (c.placeholders.length) p.placeholders = c.placeholders;
  return p;
}

export function scoreOf(a) {
  const c = a.checks;
  let s = 100 - 12 * Math.min(a.unsupported.length, 5) - 10 * c.length.issues.length - 15 * c.placeholders.length;
  if (c.addable.length && c.coverage.pct < TARGET) s -= (TARGET - c.coverage.pct) * 0.5;
  return Math.round(s);
}

const steps = p => [p.remove_claims && `remove ${p.remove_claims.length} unsupported claim${p.remove_claims.length > 1 ? 's' : ''}`,
  p.add_keywords && `add ${p.add_keywords.length} supported keyword${p.add_keywords.length > 1 ? 's' : ''} (${p.add_keywords.slice(0, 4).join(', ')})`,
  p.trim && 'trim the CV', p.placeholders && 'replace placeholders'].filter(Boolean);
const keep = a => ({ cv: a.cv, cover_letter: a.cover_letter, unsupported: a.unsupported, claims: a.claims, flags: a.flags, stats: a.stats, checks: a.checks, ats: a.ats });

// assess(a) re-runs Levels 3 and 4 on the draft and writes the results back onto it.
const defaultRounds = () => { const v = process.env.PLAN_ROUNDS; return v !== undefined && v !== '' && +v >= 0 ? +v : 2; };

export async function plan({ a, master, trace, assess, rounds = defaultRounds() }) {
  a.plan = [];
  let best = { score: scoreOf(a), draft: keep(a) }, stalled = 0;
  if (rounds === 0) return trace.push('5 Plan: switched off (PLAN_ROUNDS=0)');
  for (let r = 1; r <= rounds; r++) {
    const problems = problemsOf(a), todo = steps(problems);
    if (!todo.length) break;
    const fix = await ask(FIX, `<problems>${JSON.stringify(problems)}</problems>\n<draft>${JSON.stringify({ cv: a.cv, cover_letter: a.cover_letter })}</draft>\n<cv_facts>\n${pack(master, todo.join(' ') + ' ' + (problems.add_keywords || []).join(' '), 12000)}\n</cv_facts>`,
      { temperature: 0.2, check: shape({ cv: 'string', cover_letter: 'string' }) });
    a.cv = tidy(fix.cv); a.cover_letter = tidy(fix.cover_letter);
    await assess(a);
    const score = scoreOf(a);
    a.plan.push({ round: r, steps: todo, changes: fix.changes || [], score, unsupported: a.unsupported.length, coverage: a.checks.coverage.pct });
    trace.push(`5 Plan, round ${r}: ${todo.join(', ')}. Now ${a.unsupported.length} unsupported, coverage ${a.checks.coverage.pct}% (score ${score})`);
    if (score > best.score) { best = { score, draft: keep(a) }; stalled = 0; } else stalled++;
    if (stalled >= 2) { trace.push('5 Plan: two rounds without improvement, stopping'); break; }
  }
  Object.assign(a, best.draft); // never end on a worse version than the best seen
  const left = steps(problemsOf(a));
  if (!a.plan.length) trace.push('5 Plan: every check passed, no revision needed');
  else trace.push(left.length ? `5 Plan: kept the best version; still open: ${left.join(', ')}. Read it before sending` : `5 Plan: all checks pass after ${a.plan.length} fix round${a.plan.length > 1 ? 's' : ''}`);
}
