// Memory between runs: your preferences, uploaded documents and standing writing rules.
// A model remembers nothing by itself, so anything it should "know" about you is stored here and put into its prompt each time.
// Locally this is data/state.json. On Vercel there is no disk, so it is kept in your Gmail, in a label called Mboka.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { readState, writeState } from './mail.js';

export const blank = () => ({ profile: { name: '', keywords: [], locations: [], remote: true, minFit: 70, autoSendFit: 85, weights: {} }, style: [], docs: [] });
const backend = () => process.env.STATE_BACKEND || (process.env.VERCEL ? 'gmail' : 'file');
const file = () => join(process.env.DATA_DIR || 'data', 'state.json');
const MAX_BYTES = 1_500_000;
let cache = { at: 0, state: null };

function merge(raw) {
  const b = blank();
  return { profile: { ...b.profile, ...(raw?.profile || {}) }, style: Array.isArray(raw?.style) ? raw.style : [], docs: Array.isArray(raw?.docs) ? raw.docs : [] };
}

export async function load({ fresh = false } = {}) {
  if (!fresh && cache.state && Date.now() - cache.at < 20000) return structuredClone(cache.state);
  const raw = backend() === 'gmail' ? await readState() : JSON.parse(await readFile(file(), 'utf8').catch(() => 'null'));
  cache = { at: Date.now(), state: merge(raw) };
  return structuredClone(cache.state);
}

export async function save(state) {
  const text = JSON.stringify(state);
  if (text.length > MAX_BYTES) throw new Error('Too much saved text. Remove a document first');
  if (backend() === 'gmail') await writeState(state);
  else { await mkdir(dirname(file()), { recursive: true }); await writeFile(file() + '.tmp', text); await rename(file() + '.tmp', file()); }
  cache = { at: Date.now(), state: structuredClone(state) };
}

// Read, change, write. Always reads fresh so two tabs do not overwrite each other.
export async function update(fn) { const s = await load({ fresh: true }); await fn(s); await save(s); return s; }

const list = (v, max = 20) => (Array.isArray(v) ? v : String(v || '').split(/[,\n]/)).map(x => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, max);
const int = (v, lo, hi, d) => Number.isFinite(+v) && v !== '' && v != null ? Math.max(lo, Math.min(hi, Math.round(+v))) : d;

export function cleanProfile(input = {}, old = blank().profile) {
  const minFit = int(input.minFit, 40, 95, old.minFit);
  const weights = {};
  for (const k of ['skills', 'experience', 'domain', 'seniority', 'location']) if (input.weights?.[k] !== undefined && input.weights[k] !== '') weights[k] = int(input.weights[k], 0, 100, 0);
  return { name: String(input.name ?? old.name).trim().slice(0, 80), keywords: list(input.keywords ?? old.keywords), locations: list(input.locations ?? old.locations),
    remote: input.remote === undefined ? old.remote : !!input.remote, minFit, autoSendFit: Math.max(minFit, int(input.autoSendFit, 50, 100, old.autoSendFit)),
    weights: input.weights ? weights : old.weights };
}

export function addDoc(state, { kind, name, text }) {
  if (!['cv', 'support', 'letter'].includes(kind)) throw new Error('Unknown document type');
  if (kind === 'cv') state.docs = state.docs.filter(d => d.kind !== 'cv'); // one master CV
  const doc = { id: randomUUID().slice(0, 8), kind, name: String(name).slice(0, 120), text: text.slice(0, 60000), added: new Date().toISOString().slice(0, 10) };
  if (state.docs.filter(d => d.kind === kind).length >= 8) throw new Error('Remove an older document of this type first');
  state.docs.push(doc);
  return doc;
}

export const brief = d => ({ id: d.id, kind: d.kind, name: d.name, added: d.added, chars: d.text.length, preview: d.text.slice(0, 1200) });

// What the pipeline needs, in one fail-soft call: if the state cannot be read, defaults apply and the run carries on.
export async function context() {
  let st; try { st = await load(); } catch { st = blank(); }
  const p = st.profile;
  return { prefs: p, name: p.name, style: st.style, samples: st.docs.filter(d => d.kind === 'letter').slice(0, 2).map(d => d.text.slice(0, 2500)),
    targets: { title_keywords: p.keywords, preferred_locations: p.locations, open_to_remote: p.remote } };
}
