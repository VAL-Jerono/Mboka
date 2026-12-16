// Runs the same handlers as Vercel, on your own computer or server.
import express from 'express';
import cron from 'node-cron';
import run from '../api/run.js';
import tryIt from '../api/try.js';
import jobs from '../api/jobs.js';
import listings from '../api/listings.js';

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(new URL('../public', import.meta.url).pathname));
app.all('/api/run', run);
app.all('/api/try', tryIt);
app.all('/api/jobs', jobs);
app.all('/api/listings', listings);

const res = { status: () => res, json: o => console.log(new Date().toISOString(), JSON.stringify(o)) };
cron.schedule(process.env.CRON_SCHEDULE || '0 7 * * *', () =>
  run({ headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }, res).catch(e => console.error(e.message)),
  { timezone: process.env.TZ || 'Africa/Nairobi' });

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Mboka running at http://localhost:${port}`));
