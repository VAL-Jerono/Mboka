import { trackerFiles } from '../lib/mail.js';
import { loadTracker } from '../lib/files.js';

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'Unauthorised' });
  try {
    const db = await loadTracker(await trackerFiles());
    res.json({ rows: [...db.rows.values()].sort((a, b) => String(b.Date).localeCompare(String(a.Date))) });
  } catch (e) { res.status(500).json({ error: e.message }); }
}
