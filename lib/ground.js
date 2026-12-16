// Level 3: grounding. Every claim in the draft must be backed by your own documents.
// Three layers, because each one fails differently:
//   1. code checks numbers, contacts, organisations and credentials (cannot be talked round);
//   2. a model rules on each claim and must quote its evidence from the source;
//   3. code checks that every quoted evidence really exists in the source (a model can invent a quote as easily as a fact).
import { ask, shape } from './ai.js';
import { VERIFY } from './prompts.js';
import { unsupportedFacts } from './tools.js';
import { stems } from './retrieve.js';

const SKIP = /^(dear|yours|kind regards|best regards|warm regards|regards|sincerely|thank you)\b/i;

// The unit of checking is a claim: one CV line, or one letter sentence.
export function claimsOf(cv, letter) {
  const out = [];
  String(cv || '').split('\n').map(l => l.trim()).filter(Boolean).forEach((l, i) => {
    if (i < 2 || l.startsWith('## ')) return; // name and contact line are checked by code; headings are not claims
    out.push({ where: 'CV', text: l.replace(/^[-*\u2022]\s*/, '').slice(0, 320) });
  });
  for (const line of String(letter || '').split('\n').map(l => l.trim()).filter(Boolean)) {
    if (SKIP.test(line)) continue;
    for (const s of line.split(/(?<=[.!?])\s+/)) if (s.length >= 25) out.push({ where: 'Letter', text: s.slice(0, 320) });
  }
  return out.slice(0, 90).map((c, i) => ({ ...c, id: i + 1 }));
}

const plain = s => String(s || '').toLowerCase().replace(/[^a-z0-9%+#. ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Is the quoted evidence really in the source? Exact match, or nearly so (a few words differ).
export function evidenceFound(evidence, source) {
  const e = plain(evidence);
  if (e.length < 8) return false;
  if (plain(source).includes(e)) return 'exact';
  const t = stems(evidence), have = new Set(stems(source));
  return t.length >= 4 && t.filter(x => have.has(x)).length / t.length >= 0.85 ? 'close' : false;
}

export async function ground({ cv, letter, master, source = '' }) {
  const claims = claimsOf(cv, letter), flags = unsupportedFacts(`${cv}\n${letter}`, master, source);
  const stats = { claims: claims.length, supported: 0, unsupported: 0, notClaims: 0, unchecked: 0, fabricated: 0 };
  const bad = [];
  if (claims.length) {
    const out = await ask(VERIFY, `<source>\n${master}\n</source>\n<claims>\n${claims.map(c => `${c.id}. ${c.text}`).join('\n')}\n</claims>`,
      { temperature: 0, check: shape({ results: 'array' }) });
    const by = new Map(out.results.map(r => [+r.id, r]));
    for (const c of claims) {
      const r = by.get(c.id);
      c.verdict = String(r?.verdict || 'unchecked').toLowerCase();
      c.evidence = String(r?.evidence || '');
      if (c.verdict === 'supported' && !evidenceFound(c.evidence, master)) { c.verdict = 'unsupported'; c.note = 'the quoted evidence is not in your documents'; stats.fabricated++; }
      if (c.verdict === 'supported') stats.supported++;
      else if (c.verdict === 'unsupported') { stats.unsupported++; bad.push(c.note ? `${c.text} (${c.note})` : c.text); }
      else if (c.verdict === 'not_a_claim') stats.notClaims++;
      else { c.verdict = 'unchecked'; stats.unchecked++; }
    }
  }
  return { unsupported: [...bad, ...flags], flags, claims, stats };
}
