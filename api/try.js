import { climb } from '../lib/ladder.js';
import { providers, used } from '../lib/ai.js';
import { profile, portfolio } from '../lib/profile.js';
import { webJobs } from '../lib/sources.js';

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'Unauthorised' });
  try {
    if (req.method === 'GET') return res.json({ models: providers().map(p => `${p.name}: ${p.model}`), portfolio: (await portfolio()).status, sources: (await webJobs()).report });
    const { advert, level, feedback } = req.body || {};
    if (!advert) return res.status(400).json({ error: 'Paste an advert first' });
    const out = await climb(advert, await profile(), Number(level), { feedback });
    res.json({ ...out, models: { ...used } });
  } catch (e) { res.status(500).json({ error: e.message }); }
}
