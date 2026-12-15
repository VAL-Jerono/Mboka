import { climb } from '../lib/ladder.js';
import { providers, used } from '../lib/ai.js';
import { profile, portfolio } from '../lib/profile.js';
import { masterCv, trackerFiles } from '../lib/mail.js';
import { webJobs } from '../lib/sources.js';

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'Unauthorised' });
  try {
    if (req.method === 'GET') {
      const ok = async fn => { try { return await fn(); } catch (e) { return `Problem: ${e.message}`; } };
      const [pf, sources, cv, mailbox] = await Promise.all([
        ok(async () => (await portfolio()).status),
        ok(async () => (await webJobs()).report),
        ok(async () => `Read ${(await masterCv()).length} characters`),
        ok(async () => `Connected, ${(await trackerFiles()).length} tracker file(s) found`)
      ]);
      return res.json({ autoSend: process.env.AUTO_SEND === 'true', models: providers().map(p => `${p.name}: ${p.model}`), portfolio: pf, cv, mailbox, sources });
    }
    const { advert, level, feedback } = req.body || {};
    if (!advert) return res.status(400).json({ error: 'Paste an advert first' });
    const out = await climb(advert, await profile(), Number(level), { feedback });
    res.json({ ...out, models: { ...used } });
  } catch (e) { res.status(500).json({ error: e.message }); }
}
