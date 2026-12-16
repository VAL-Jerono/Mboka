// A stand-in model with just enough behaviour to test the pipeline offline. It can be told to misbehave.
import http from 'node:http';
import { stems } from '../lib/retrieve.js';

export const CV = `Jane Doe
jane@example.com | +254 700 123 456 | Nairobi
## Profile
Data analyst with insurance experience.
## Experience
- Built claims dashboards in Power BI for Britam Insurance, cutting report time by 40%
- Trained gradient boosting models in Python and SQL on 2 million policy records
## Skills
- Python, SQL, Power BI, Excel
## Education
- MSc Data Science, Strathmore University, 2024`;

export const ADVERT = `Data Analyst at Heritage Insurers. Nairobi. Requirements: SQL, Power BI, Python, Kubernetes. Deadline: 31 December 2027.
Send your CV to careers@heritage.co.ke`;

const block = (s, tag) => s.match(new RegExp(`<${tag}>\\n?([\\s\\S]*?)\\n?</${tag}>`))?.[1] ?? '';
const LETTER_PARA = 'I built claims dashboards in Power BI and trained gradient boosting models in Python and SQL on policy records. ' +
  'I would welcome the chance to bring the same rigour to your team and to discuss how that work could help with the role you describe in your advert.';

export async function mockModel() {
  const m = { calls: [], seen: [], hallucinate: false, lie: false, fixDoesNothing: false, failAssessments: false, writes: 0 };
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      const body = JSON.parse(b), sys = body.messages[0].content, user = body.messages.at(-1).content, task = sys.match(/TASK: (\w+)/)?.[1];
      m.calls.push(task); m.seen.push({ task, user, messages: body.messages });
      if (task === 'ASSESS_LISTINGS' && m.failAssessments) {
        res.statusCode = 429; res.setHeader('retry-after', '600'); return res.end('Rate limit reached');
      }
      const out = respond(task, user, body.messages);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }], usage: { prompt_tokens: 100, completion_tokens: 50 } }));
    });
  });
  function respond(task, user, messages) {
    if (task === 'ASSESS_LISTINGS') {
      const jobs = JSON.parse(block(user, 'jobs') || '[]');
      return { assessments: jobs.map(j => ({ id: j.id, company: 'Heritage Insurers', title: j.title, requirements_written: true,
        keywords: ['SQL', 'Power BI', 'Python', 'Kubernetes'], must_haves_missing: ['Kubernetes'],
        scores: { skills: 88, experience: 80, domain: 85, seniority: 80, location: 100 },
        reasons: { skills: 'SQL, Power BI and Python are in the CV' } })) };
    }
    if (task === 'SCREEN') {
      const src = block(user, 'source'), good = /Data Analyst/i.test(src), fee = /registration fee/i.test(src);
      return { company: good ? 'Heritage Insurers' : 'Kitchen Co', title: good ? 'Data Analyst' : 'Chef', requirements_written: !/title only/i.test(src), method: 'email',
        apply_email: src.match(/[\w.]+@[\w.]+\.\w+/)?.[0] || '', phone: '', link: '', deadline: src.match(/Deadline: ([^.\n]+)/)?.[1] || '', documents: ['cv', 'cover_letter'], extras: [],
        keywords: good ? ['SQL', 'Power BI', 'Python', 'Kubernetes', 'ETL'] : ['cooking'], pay_to_apply: fee,
        scores: good ? { skills: 88, experience: 80, domain: 85, seniority: 80, location: 100 } : { skills: 5, experience: 10, domain: 0, seniority: 40, location: 100 },
        must_haves_missing: good ? ['Kubernetes'] : ['cooking'], reasons: { skills: 'SQL, Power BI and Python are in the CV' } };
    }
    if (task === 'WRITE') {
      m.writes++;
      const facts = JSON.parse(block(user, 'job_facts') || '{}'), cvText = block(user, 'cv');
      const exp = cvText.split('\n').filter(l => l.startsWith('- ') && /Built|Trained/.test(l));
      const cv = ['Jane Doe', 'jane@example.com | +254 700 123 456 | Nairobi', '## Profile', 'Data analyst with insurance experience.', '## Experience', ...exp,
        ...(m.hallucinate && m.writes === 1 ? ['- Grew revenue by 73% at Acme Holdings Ltd'] : [])].join('\n');
      const letter = `Dear Hiring Manager,\n\n${LETTER_PARA}\n\n${LETTER_PARA}\n\n${LETTER_PARA}\n\nKind regards,\nJane Doe`;
      return { subject: `Application: ${facts.title}`, cv, cover_letter: letter };
    }
    if (task === 'VERIFY') {
      const source = block(user, 'source'), have = new Set(stems(source)), lines = source.split('\n').map(l => l.replace(/^- /, '').trim()).filter(Boolean);
      const results = [...block(user, 'claims').matchAll(/^(\d+)\. (.*)$/gm)].map(([, id, text]) => {
        if (/welcome|excited|apply/i.test(text)) return { id: +id, verdict: 'not_a_claim', evidence: '' };
        if (m.lie && /Python/.test(text)) return { id: +id, verdict: 'supported', evidence: 'Led a team of fifty engineers at a global bank' };
        const t = stems(text), score = t.filter(x => have.has(x)).length / t.length;
        if (/Acme/.test(text) || score < 0.6) return { id: +id, verdict: 'unsupported', evidence: '' };
        const best = lines.map(l => [l, stems(l).filter(x => t.includes(x)).length]).sort((a, b) => b[1] - a[1])[0][0];
        return { id: +id, verdict: 'supported', evidence: best };
      });
      return { results };
    }
    if (task === 'FIX') {
      const d = JSON.parse(block(user, 'draft')), p = JSON.parse(block(user, 'problems'));
      if (m.fixDoesNothing) return { ...d, changes: [] };
      const bad = (p.remove_claims || []).flatMap(c => [c.replace(/^.*?: /, ''), c.split(' (')[0]]);
      const drop = l => bad.some(x => x && l.includes(x));
      const cv = d.cv.split('\n').filter(l => !drop(l));
      if (p.add_keywords?.length) cv.push('## Skills', `- ${p.add_keywords.join(', ')}`);
      return { cv: cv.join('\n'), cover_letter: d.cover_letter.split('\n').filter(l => !drop(l)).join('\n'), changes: ['applied fixes'] };
    }
    if (task === 'REVISE') {
      const fb = block(user, 'feedback'), d = JSON.parse(block(user, 'draft'));
      if (/kubernetes/i.test(fb)) return { ...d, changes: [], refused: ['Kubernetes is not in your CV'] };
      if (/shorter/i.test(fb)) return { ...d, cover_letter: `Dear Hiring Manager,\n\n${LETTER_PARA}\n\n${LETTER_PARA.split('. ')[0]}.\n\nKind regards,\nJane Doe`, changes: ['shortened the letter'], refused: [] };
      return { ...d, changes: ['edited'], refused: [] };
    }
    return {};
  }
  await new Promise(r => srv.listen(0, r));
  m.url = `http://127.0.0.1:${srv.address().port}`;
  m.close = () => srv.close();
  m.reset = () => { m.calls = []; m.seen = []; m.hallucinate = m.lie = m.fixDoesNothing = m.failAssessments = false; m.writes = 0; };
  return m;
}
