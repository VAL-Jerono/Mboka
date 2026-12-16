import { jobEmails, masterCv } from '../lib/mail.js';
import { webJobs } from '../lib/sources.js';
import { scoreListings } from '../lib/listings.js';

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorised' });
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const [cvResult, webResult, emailResult] = await Promise.allSettled([masterCv(), webJobs(), jobEmails()]);
    if (cvResult.status === 'rejected') throw cvResult.reason;
    const web = webResult.status === 'fulfilled' ? webResult.value : { jobs: [], report: [] };
    const emails = emailResult.status === 'fulfilled' ? emailResult.value : [];
    const unique = new Map();
    for (const job of [...emails, ...web.jobs]) {
      const key = String(job.id || `${job.source}|${job.title}|${job.text}`).toLowerCase();
      if (!unique.has(key)) unique.set(key, job);
    }
    const jobs = [...unique.values()];
    const { rows, assessmentBatches } = await scoreListings(jobs, cvResult.value);
    const sources = [
      ...web.report,
      emailResult.status === 'fulfilled'
        ? { source: 'email', ok: 'yes', fetched: emails.length, matched: emails.length }
        : { source: 'email', ok: `Problem: ${emailResult.reason.message}`, fetched: 0, matched: 0 }
    ];
    if (webResult.status === 'rejected') {
      sources.unshift({ source: 'web', ok: `Problem: ${webResult.reason.message}`, fetched: 0, matched: 0 });
    }
    res.json({ rows, sources, cvCharacters: cvResult.value.length, assessmentBatches });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
}
