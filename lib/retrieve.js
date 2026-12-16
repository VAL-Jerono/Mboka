// Retrieval without a model: turn text into weighted word vectors and compare them (TF-IDF and cosine similarity).
// This is the classic information-retrieval step that embeddings later replace with learned vectors.
// Used to (1) rank job listings before spending model calls and (2) pick the CV passages that matter when a CV is too long.

const STOP = new Set(('a an the and or of to in on for with at by from as is are was were be been being this that these those it its our your their we you they ' +
  'will can may must should would could have has had not but if than then so such also into over under about per via etc across within including ' +
  'job role position candidate applicant company team work working experience year years requirements responsibilities apply application').split(' '));
const JOB_STOP = new Set(('ability abilities required requirements qualification qualifications preferred minimum demonstrate demonstrated proven excellent strong good ' +
  'knowledge skills skill experience experienced responsibility responsibilities duties applicant applicants candidate candidates position positions role roles ' +
  'company organization organisation environment years year including must have deadline closing send sent cv resume cvs email careers vacancy ' +
  'january february march april june july august september october november december monday tuesday wednesday thursday friday saturday sunday').split(' '));
const SHORT_TERMS = new Set(['ai', 'bi', 'hr', 'it', 'ml', 'qa', 'sql', 'ux', 'ui', 'js', 'r']);
const PHRASES = ['artificial intelligence', 'business intelligence', 'cloud computing', 'customer service', 'data analysis', 'data analytics',
  'data science', 'financial analysis', 'financial reporting', 'human resources', 'machine learning', 'natural language processing',
  'power bi', 'project management', 'quality assurance', 'risk management', 'stakeholder management', 'statistical analysis'];

// Light stemming so "analysts", "analysing" and "analyst" meet in the middle. Crude on purpose: both sides are stemmed the same way.
export const stem = w => w.length > 4 && !w.endsWith('ss') ? w.replace(/(ing|ed|es|s)$/, '') : w;
export const words = s => (String(s).toLowerCase().match(/[a-z0-9][a-z0-9+#.]*/g) || []).map(w => w.replace(/\.+$/, '')).filter(Boolean);
export const stems = s => words(s).map(stem);
const terms = s => stems(s).filter(w => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));

export function extractKeywords(text, limit = 15) {
  const source = String(text || '').toLowerCase().replace(/https?:\/\/\S+|\b[\w.+-]+@[\w.-]+\.\w+\b/g, ' ');
  const found = new Map();
  const phrases = PHRASES.map(phrase => ({
    phrase,
    matches: [...source.matchAll(new RegExp(`\\b${phrase}\\b`, 'g'))]
  })).filter(item => item.matches.length);
  const phraseTerms = new Set(phrases.flatMap(item => item.phrase.split(' ')));
  const add = (key, label, count, first) => {
    const item = found.get(key) || { label, count: 0, first };
    item.count += count;
    found.set(key, item);
  };
  for (const [i, word] of words(source).entries()) {
    const normalized = stem(word);
    if (phraseTerms.has(word) || (word.length < 3 && !SHORT_TERMS.has(word)) || STOP.has(word) || STOP.has(normalized) ||
      JOB_STOP.has(word) || JOB_STOP.has(normalized) || /^\d+$/.test(word)) continue;
    add(normalized, word, 1, i);
  }
  for (const { phrase, matches } of phrases)
    add(phrase, phrase, matches.length * 2, words(source.slice(0, matches[0].index)).length);
  return [...found.values()].sort((a, b) => b.count - a.count || a.first - b.first)
    .slice(0, limit).map(item => item.label);
}

function vectors(texts) {
  const docs = texts.map(t => { const tf = new Map(); for (const w of terms(t)) tf.set(w, (tf.get(w) || 0) + 1); return tf; });
  const df = new Map();
  for (const tf of docs) for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1);
  const n = docs.length;
  return docs.map(tf => {
    const v = new Map(); let norm = 0;
    for (const [w, c] of tf) { const x = (1 + Math.log(c)) * (Math.log((1 + n) / (1 + df.get(w))) + 1); v.set(w, x); norm += x * x; }
    return { v, norm: Math.sqrt(norm) || 1 };
  });
}

// Similarity of the query to each text, 0 to 1.
export function similarity(query, texts) {
  const [q, ...rest] = vectors([query, ...texts]);
  return rest.map(d => { let dot = 0; for (const [w, x] of q.v) dot += x * (d.v.get(w) || 0); return dot / (q.norm * d.norm); });
}

// Most promising listings first. Only a few listings per day reach the model, so the order decides which ones.
export function rankJobs(jobs, cv) {
  if (jobs.length < 2 || !cv) return jobs;
  const s = similarity(cv, jobs.map(j => `${j.title} ${j.title} ${j.text}`));
  return jobs.map((j, i) => ({ ...j, match: Math.round(1000 * s[i]) / 1000 })).sort((a, b) => b.match - a.match);
}

export function chunk(text, max = 700) {
  const parts = String(text).split(/\n{2,}|\n(?=##\s)/).map(s => s.trim()).filter(Boolean), out = [];
  for (const p of parts) {
    if (out.length && out[out.length - 1].length + p.length < max / 2) out[out.length - 1] += '\n' + p;
    else if (p.length <= max) out.push(p);
    else for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max));
  }
  return out;
}

// Keeps the whole text if it fits the budget. Otherwise keeps the first chunk (name and contact) plus the passages closest to the query, in original order.
export function pack(text, query, budget = 20000) {
  text = String(text || '');
  if (text.length <= budget) return text;
  const parts = chunk(text), s = similarity(query, parts);
  const keep = new Set([0]); let used = parts[0].length;
  for (const i of parts.map((_, i) => i).sort((a, b) => s[b] - s[a])) {
    if (keep.has(i) || used + parts[i].length > budget) continue;
    keep.add(i); used += parts[i].length;
  }
  return [...keep].sort((a, b) => a - b).map(i => parts[i]).join('\n\n');
}
