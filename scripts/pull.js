// Saves the latest tracker to Documents/JobTracker. Run: node --env-file=.env scripts/pull.js
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { trackerFiles } from '../lib/mail.js';
import { loadTracker, saveTracker } from '../lib/files.js';

const dir = join(homedir(), 'Documents', 'JobTracker');
await mkdir(dir, { recursive: true });
const file = join(dir, `job-tracker-${new Date().toISOString().slice(0, 16).replace(/:/g, '')}.xlsx`);
await writeFile(file, await saveTracker(await loadTracker(await trackerFiles())));
console.log('Saved', file);
