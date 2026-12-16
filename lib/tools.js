// Level 4: tools. Plain functions the pipeline calls instead of asking a model. They are free, repeatable and cannot hallucinate,
// so anything that can be checked in code is checked here, and the model is kept for judgement and writing.
import dns from 'node:dns/promises';
import net from 'node:net';
import { stems } from './retrieve.js';

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = s => String(s || '').toLowerCase().replace(/(\d),(?=\d)/g, '$1').replace(/\s+/g, ' ');
export const wordCount = s => String(s || '').split(/\s+/).filter(Boolean).length;
export const tidy = s => String(s || '').replace(/\s*[\u2013\u2014]\s*/g, ', ');

// ---------- keyword coverage ----------
// Groups of terms that mean the same thing. Extend this list as you meet new ones in adverts.
const SYNONYMS = [['machine learning', 'ml'], ['artificial intelligence', 'ai'], ['natural language processing', 'nlp'], ['power bi', 'powerbi'],
  ['extract transform load', 'etl'], ['key performance indicator', 'kpi'], ['structured query language', 'sql'], ['data visualisation', 'data visualization'],
  ['statistical modelling', 'statistical modeling'], ['microsoft excel', 'ms excel', 'excel'], ['programme', 'program'], ['analyse', 'analyze'],
  ['actuarial', 'actuary'], ['js', 'javascript'], ['postgres', 'postgresql']];
const variants = kw => { const k = kw.toLowerCase().trim(); return SYNONYMS.find(g => g.includes(k)) || [k]; };

// Matches whole words after stemming, so "AI" does not match "maintain" and "analysts" matches "analyst".
export function keywordCoverage(text, keywords = []) {
  const hay = ` ${stems(text).join(' ')} `, hit = [], miss = [];
  for (const kw of keywords) (variants(kw).some(v => hay.includes(` ${stems(v).join(' ')} `)) ? hit : miss).push(kw);
  return { pct: keywords.length ? Math.round(100 * hit.length / keywords.length) : 100, hit, miss, total: keywords.length };
}

// Missing keywords split into ones your CV really supports (safe to add) and genuine gaps (never add; worth learning).
export function splitGaps(miss, master) {
  const { hit } = keywordCoverage(master, miss);
  return { addable: hit, gaps: miss.filter(k => !hit.includes(k)) };
}

// ---------- shape of the documents ----------
export function lengthCheck(cv, letter) {
  const maxCv = +process.env.CV_MAX_WORDS || 850, c = wordCount(cv), l = wordCount(letter), issues = [];
  if (c > maxCv) issues.push(`CV is ${c} words, over the ${maxCv} that fit two pages`);
  if (letter && l > 330) issues.push(`Letter is ${l} words, over 330`);
  if (letter && l < 120) issues.push(`Letter is ${l} words, under 120`);
  return { cvWords: c, letterWords: l, issues };
}
export const placeholdersIn = text => [...new Set(String(text || '').match(/\[[^\]\n]{2,40}\]|\{\{[^}]*\}\}|\bXYZ\b|lorem ipsum/gi) || [])];
export const styleIssues = text => [/[\u2013\u2014]/.test(text) && 'dashes', /\p{Extended_Pictographic}/u.test(text) && 'emoji'].filter(Boolean);

// ---------- facts the draft may not invent ----------
const PHONE = /\+?\d[\d\s().-]{7,}\d/g;
const ORG = /\b([A-Z][\w&'.-]*(?:\s+(?:of|and|for|the|&)?\s*[A-Z][\w&'.-]*){0,4}\s+(?:University|Institute|College|School|Ltd|Limited|Bank|Company|Corporation|Foundation|Group|Insurance|Assurance|Authority|Commission|Agency|Hospital|Centre|Center|Council|Inc|PLC|Plc))\b/g;
const CREDENTIALS = ['PhD', 'MSc', 'BSc', 'MBA', 'ACII', 'CFA', 'FRM', 'ACCA', 'CPA', 'PMP', 'FIA', 'FSA', 'ASA', 'CISA', 'ITIL'];

// Numbers, contact details, organisations and credentials in the draft must appear in the CV (or, for the letter, the advert).
export function unsupportedFacts(draft, master, advert = '') {
  const have = squash(`${master}\n${advert}`), flags = [], digitsOnly = have.replace(/\D/g, '');
  const text = String(draft || '');
  for (const m of text.match(PHONE) || []) { const d = m.replace(/\D/g, ''); if (d.length >= 8 && !digitsOnly.includes(d)) flags.push(`Phone number not in your CV: ${m.trim()}`); }
  for (const e of new Set(text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || [])) if (!have.includes(e.toLowerCase())) flags.push(`Email not in your CV: ${e}`);
  const seen = new Set();
  for (const m of text.replace(PHONE, ' ').matchAll(/\b(\d[\d,]*(?:\.\d+)?)\s?(%|percent|k\b|m\b|bn\b|million\b|billion\b)?/gi)) {
    const num = m[1].replace(/,/g, ''), unit = m[2] || '', value = parseFloat(num);
    if (!unit && value < 10) continue; // small counts ("3 projects") are left to the model check
    if (seen.has(num + unit)) continue; seen.add(num + unit);
    if (!new RegExp(`(?<![\\d.])${esc(num)}(?!\\d)`).test(have)) flags.push(`Number not in your CV: ${m[0].trim()}`);
  }
  for (const m of text.matchAll(ORG)) {
    const t = m[1].split(/\s+/);
    if (!t.some((_, k) => t.length - k >= 2 && have.includes(t.slice(k).join(' ').toLowerCase()))) flags.push(`Organisation not in your CV: ${m[1]}`);
  }
  for (const c of CREDENTIALS) if (new RegExp(`\\b${c}\\b`).test(text) && !new RegExp(`\\b${c}\\b`, 'i').test(have)) flags.push(`Credential not in your CV: ${c}`);
  return flags;
}

// ---------- the advert itself ----------
export function scamCheck(text, { email = '' } = {}) {
  const t = String(text || ''), flags = [];
  const fee = [/\b(registration|application|processing|training|interview|admin(?:istration)?|medical|visa|recruitment|placement)\s+(?:fee|fees|charges?|payment)\b/gi,
    /\b(?:pay|send|deposit)\s+(?:us\s+)?(?:a\s+|the\s+)?(?:small\s+)?(?:fee|deposit|money|ksh|kes|usd)\b/gi, /\bapplicants?\s+(?:must|will need to|are required to)\s+pay\b/gi];
  const pay = fee.some(re => [...t.matchAll(re)].some(m => !/\b(no|not|never|without|free of|nor|don'?t|doesn'?t|zero)\b[^.]{0,40}$/i.test(t.slice(Math.max(0, m.index - 45), m.index + m[0].length))));
  if (pay) flags.push('Asks applicants to pay money');
  if (/guaranteed\s+(job|income|employment|salary)/i.test(t)) flags.push('Promises a guaranteed job or income');
  if (/\b(gmail|yahoo|hotmail|outlook|aol|proton(mail)?)\./i.test(email.split('@')[1] || '')) flags.push('Applications go to a free mail address');
  return { pay, flags };
}

// Adverts are untrusted text. If one tries to talk to an AI, say so, and never let it change what the code does.
export function injectionCheck(text) {
  const t = String(text || '');
  return [/ignore (all |any |the )?(previous|prior|above|earlier) (instructions|prompts?)/i, /disregard (the |all )?(system|previous|above)/i, /system prompt/i,
    /you are (now )?(an? )?(ai|assistant|language model)\b/i, /as an ai\b/i, /(rate|score|rank) (this|the) (candidate|applicant|application) (as )?(100|highly|perfect|top)/i, /<\/?(system|instructions?)>/i]
    .filter(re => re.test(t)).length ? ['The advert contains text aimed at an AI. It was treated as data and not obeyed'] : [];
}

// Only trust an address that literally appears in the advert.
export const verifiedEmail = (email, advert) =>
  /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email || '') && String(advert).toLowerCase().includes(email.toLowerCase()) ? email : '';

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
export function deadlineInfo(text, now = new Date()) {
  const t = String(text || ''), today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let y, mo, d, m;
  if ((m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) [y, mo, d] = [+m[1], +m[2] - 1, +m[3]];
  else if ((m = t.match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/))) [d, mo, y] = [+m[1], +m[2] - 1, +m[3]]; // day first, as in Kenya
  else {
    for (const x of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?([a-z]{3,9})\.?,?\s*(\d{4})?/gi))
      if (MONTHS[x[2].slice(0, 3).toLowerCase()] != null) { [d, mo, y] = [+x[1], MONTHS[x[2].slice(0, 3).toLowerCase()], x[3] ? +x[3] : undefined]; break; }
    if (d == null) for (const x of t.matchAll(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/gi))
      if (MONTHS[x[1].slice(0, 3).toLowerCase()] != null) { [mo, d, y] = [MONTHS[x[1].slice(0, 3).toLowerCase()], +x[2], x[3] ? +x[3] : undefined]; break; }
  }
  if (d == null || mo == null || d < 1 || d > 31) return null;
  const hadYear = y != null; y ??= now.getUTCFullYear();
  let when = Date.UTC(y, mo, d);
  if (!hadYear && when < today - 90 * 864e5) when = Date.UTC(y + 1, mo, d); // "30 December" written last month means next year
  const daysLeft = Math.round((when - today) / 864e5);
  return { iso: new Date(when).toISOString().slice(0, 10), daysLeft, expired: daysLeft < 0 };
}

// One call that runs every check on a draft. The pipeline reads the result; nothing here calls a model.
export function runChecks({ cv, letter, keywords = [], master, deadline }) {
  const coverage = keywordCoverage(cv, keywords), { addable, gaps } = splitGaps(coverage.miss, master);
  return { coverage, addable, gaps, length: lengthCheck(cv, letter), placeholders: placeholdersIn(`${cv}\n${letter}`), deadline: deadlineInfo(deadline) };
}

export function describeChecks(c) {
  return [`keyword coverage ${c.coverage.pct}%${c.coverage.miss.length ? ` (missing: ${c.coverage.miss.slice(0, 6).join(', ')})` : ''}`,
    c.gaps.length ? `${c.gaps.length} real gap${c.gaps.length > 1 ? 's' : ''}: ${c.gaps.slice(0, 5).join(', ')}` : null,
    c.length.issues.length ? c.length.issues.join('; ') : `length ok (CV ${c.length.cvWords} words)`,
    c.placeholders.length ? `placeholders left: ${c.placeholders.join(', ')}` : null,
    c.deadline ? (c.deadline.expired ? `deadline passed on ${c.deadline.iso}` : `${c.deadline.daysLeft} days to deadline`) : null].filter(Boolean).join('; ');
}

// ---------- fetching an advert from a link ----------
const privateIp = ip => net.isIP(ip) === 4
  ? /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip)
  : /^(::1?$|f[cd]|fe80)/i.test(ip) || (ip.toLowerCase().startsWith('::ffff:') && privateIp(ip.slice(7)));

async function publicUrl(u) {
  const url = new URL(u);
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only http and https links can be fetched');
  if (process.env.ALLOW_PRIVATE_FETCH === 'true') return url;
  const addrs = await dns.lookup(url.hostname, { all: true });
  if (addrs.some(a => privateIp(a.address))) throw new Error('That address is on a private network and will not be fetched');
  return url;
}

const toText = html => String(html || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/<(script|style|nav|footer|header|svg|noscript|form)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<li[^>]*>/gi, '\n- ').replace(/<\/(p|div|li|h\d|tr|ul|ol)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// Many job pages need JavaScript, but they also publish the whole advert as schema.org JobPosting data. Read that first.
function jobPosting(html) {
  const found = [], walk = x => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    if (/JobPosting/.test([].concat(x['@type'] || []).join(' '))) found.push(x);
    walk(x['@graph']);
  };
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(m[1])); } catch { /* not JSON */ } }
  const j = found[0];
  if (!j) return null;
  const where = [].concat(j.jobLocation || []).map(l => [l.address?.addressLocality, l.address?.addressRegion, l.address?.addressCountry?.name || l.address?.addressCountry].filter(Boolean).join(', ')).filter(Boolean).join('; ');
  return { title: j.title || '', text: [`${j.title || 'Job'} at ${j.hiringOrganization?.name || 'unknown employer'}.`, where && `Location: ${where}.`, j.jobLocationType && `Work type: ${j.jobLocationType}.`,
    j.employmentType && `Employment: ${[].concat(j.employmentType).join(', ')}.`, j.validThrough && `Closing date: ${j.validThrough}.`, toText(j.description)].filter(Boolean).join('\n') };
}

export async function fetchAdvert(link) {
  let url = await publicUrl(link), r;
  for (let hop = 0; hop < 4; hop++) {
    r = await fetch(url, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (compatible; Mboka)', accept: 'text/html,application/xhtml+xml' }, signal: AbortSignal.timeout(15000) });
    const next = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (!next) break;
    url = await publicUrl(new URL(next, url).href);
  }
  if (!r.ok) throw new Error(`The site answered ${r.status}`);
  if (/pdf/i.test(r.headers.get('content-type') || '')) throw new Error('That link is a PDF. Download it and use the upload button instead');
  const html = (await r.text()).slice(0, 2_000_000), ld = jobPosting(html);
  let text = ld ? ld.text : '';
  if (text.length < 400) text = `${text}\n${toText(html)}`.trim();
  if (text.length < 400) throw new Error('The page gave too little text. It may need JavaScript or a login. Paste the advert text instead');
  return { text: `${text.slice(0, 12000)}\n${url.href}`, title: ld?.title || '', structured: !!ld, source: url.hostname };
}
