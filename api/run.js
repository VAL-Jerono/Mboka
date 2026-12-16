import { webJobs } from '../lib/sources.js';
import { trackerFiles, jobEmails, send, draft } from '../lib/mail.js';
import { used } from '../lib/ai.js';
import { climb } from '../lib/ladder.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { profile } from '../lib/profile.js';
import { loadTracker, saveTracker, toDocx } from '../lib/files.js';

const MAX_EVAL = 8, MAX_APPLY = 3;

export default async function handler(req, res) {
  try { return await main(req, res); } catch (e) { console.error(e); return res.status(500).json({ error: e.message }); }
}

async function main(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'Unauthorised' });

  const start = Date.now(), live = process.env.AUTO_SEND === 'true';
  const master = await profile();
  const db = await loadTracker(await trackerFiles());
  const mailTracker = async (subject, text) => {
    const content = await saveTracker(db);
    if (process.env.DATA_DIR) { // local mirror; overwritten each run, so copy it before editing
      const dir = join(process.env.DATA_DIR, 'tracker');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'job-tracker.xlsx'), content);
    }
    return send({ to: process.env.GMAIL_USER, subject, text, attachments: [{ filename: 'job-tracker.xlsx', content }] });
  };
  const mails = await jobEmails(), web = await webJobs();
  const trackedIds = new Set([...db.rows.values()].flatMap(row => [row.Key, row.Link]).filter(Boolean));
  const fresh = [];
  for (const job of [...mails, ...web.jobs]) {
    const id = String(job.id || '');
    if (!id || db.seen.has(id) || trackedIds.has(id)) continue;
    fresh.push({ ...job, id });
    trackedIds.add(id);
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const s of [...web.report, { source: 'email', ok: 'yes', fetched: mails.length, matched: mails.length }]) {
    const prev = +db.runs.get(`${today}|${s.source}`)?.New || 0;
    db.runs.set(`${today}|${s.source}`, { Date: today, Source: s.source, Reached: s.ok, Fetched: s.fetched, Matched: s.matched, New: prev + fresh.filter(j => j.source === s.source).length });
  }
  let checked = 0, prepared = 0;

  for (const job of fresh) {
    if (checked >= MAX_EVAL || prepared >= MAX_APPLY || Date.now() - start > 150000) break;
    checked++;
    let key = String(job.id), trackedRow;
    try {
      const a = await climb(job.text, master);
      db.seen.add(job.id);
      const company = a.company || job.company || '';
      const title = a.title || job.title || 'Untitled listing';
      if (db.rows.has(key)) continue;

      // only trust an address that literally appears in the advert
      const email = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(a.apply_email) && job.text.toLowerCase().includes(a.apply_email.toLowerCase()) ? a.apply_email : '';
      const simple = a.method === 'email' && email && !a.extras?.length && !a.unsupported?.length;
      const reasons = [];
      if (a.fit < 70) reasons.push(`Fit is below the preparation threshold (${a.fit}).`);
      if (!a.requirements_written) reasons.push('Requirements are not sufficiently written.');
      if (!a.cv) reasons.push('No tailored CV was generated.');
      const row = {
        Key: key, Date: today, Company: company, Title: title, Fit: a.fit ?? '', 'ATS %': a.ats ?? '',
        Source: job.source || '', Method: a.method || 'AI', Email: email, Phone: a.phone || '',
        Link: a.link || job.id || '', Deadline: a.deadline || '',
        'Extra requirements': (a.extras || []).join('; '),
        Status: reasons.length ? 'Manual action' : simple ? (live ? 'Applied' : 'Drafted') : 'Manual action',
        Notes: [...(a.unsupported?.length ? [`Check claims: ${a.unsupported.join('; ')}`] : []), ...reasons].join(' ')
      };
      trackedRow = row;
      db.rows.set(key, trackedRow);
      if (reasons.length) continue;

      const cv = a.cv, letter = a.cover_letter;
      const attachments = [{ filename: 'Valerie_Kiprop_CV.docx', content: await toDocx(cv) }];
      if (a.documents?.includes('cover_letter')) attachments.push({ filename: 'Valerie_Kiprop_Cover_Letter.docx', content: await toDocx(letter) });
      const msg = { to: email || undefined, subject: a.subject || `Application: ${a.title}`, text: letter, attachments };

      prepared++;
      if (simple && live) {
        await mailTracker('JOB TRACKER', `Sending: ${a.title} at ${a.company}`); // record first, so a crash cannot send twice
        await send(msg);
      } else await draft(msg);
    } catch (e) {
      console.error(job.title, e.message);
      db.seen.add(job.id);
      if (trackedRow) {
        trackedRow.Status = 'Manual action';
        trackedRow.Notes = [trackedRow.Notes, `Processing failed: ${e instanceof Error ? e.message : String(e)}`].filter(Boolean).join(' ');
      } else if (!db.rows.has(key)) {
        const title = job.title || 'Untitled listing';
        const company = job.company || '';
        key = key || `${company}|${title}`.toLowerCase();
        db.rows.set(key, {
          Key: key, Date: today, Company: company, Title: title, Fit: '', 'ATS %': '',
          Method: 'Not assessed', Email: '', Phone: '', Link: job.id || '', Deadline: '',
          'Extra requirements': '', Status: 'Manual action',
          Notes: `Assessment failed: ${e instanceof Error ? e.message : String(e)}`,
          Source: job.source || ''
        });
      }
    }
  }

  const monday = new Date().getUTCDay() === 1;
  if (monday) {
    const due = [...db.rows.values()].filter(r => /^(Applied|Interview)/.test(r.Status) && Date.now() - Date.parse(r.Date) > 7 * 864e5);
    const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
    const week = [...db.rows.values()].filter(r => r.Date >= since);
    const list = a => a.map(r => `- ${r.Title}, ${r.Company} (${r.Status}) ${r.Email || r.Link}`).join('\n') || '- None';
    const sites = {};
    for (const r of db.runs.values()) if (r.Date >= since) {
      const x = sites[r.Source] ||= { days: 0, ok: 0, fresh: 0 };
      x.days++; x.ok += r.Reached === 'yes'; x.fresh += +r.New;
    }
    await mailTracker('JOB TRACKER weekly update', [
      'Sources accessed in the last 7 days:', ...Object.entries(sites).map(([n, x]) => `- ${n}: reached ${x.ok} of ${x.days} days, ${x.fresh} new listings`),
      '', 'Applied:', list(week.filter(r => r.Status === 'Applied')),
      '', 'Awaiting you (drafted or manual):', list(week.filter(r => /Drafted|Manual/.test(r.Status))),
      '', 'Follow up:', list(due),
      '', 'Please update the Status column and reply to this email with the saved file attached.'].join('\n'));
  } else await mailTracker('JOB TRACKER', `${checked} checked, ${prepared} prepared. ${live ? 'Auto-send is ON.' : 'Review your Gmail Drafts.'}`);

  res.json({ models: { ...used }, found: fresh.length, checked, prepared, autoSend: live });
}
