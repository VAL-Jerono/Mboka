// The facts the agent may use: the emailed MASTER CV plus the portfolio page.
import { masterCv } from './mail.js';
import { load } from './store.js';

export async function portfolio() {
  const url = process.env.PORTFOLIO_URL;
  if (!url) return { text: '', status: 'PORTFOLIO_URL not set' };
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = (await r.text())
      .replace(/<(script|style|nav|svg)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ')
      .split('People who directly managed')[0].trim(); // leave referees out
    const found = ['About', 'Journey', 'Work', 'Craft'].filter(s => new RegExp(`\\b${s}\\b`, 'i').test(text));
    if (text.length < 1000) return { text: '', status: 'Page returned too little text, not used' };
    return { text: text.slice(0, 30000), status: `Read ${text.length} characters; sections seen: ${found.join(', ')}` };
  } catch (e) { return { text: '', status: `Not read: ${e.message}` }; }
}

// The CV you uploaded in the app wins; otherwise data/cv or the MASTER CV email, as before. Supporting documents add evidence the checks can use.
// Past cover letters are not facts, only voice, so they are not included here.
export async function profile() {
  const [st, p] = await Promise.all([load().catch(() => null), portfolio()]);
  const cv = st?.docs.find(d => d.kind === 'cv')?.text || await masterCv();
  const more = (st?.docs || []).filter(d => d.kind === 'support').map(d => `SUPPORTING DOCUMENT (${d.name}):\n${d.text}`);
  return [cv, ...more, p.text && `PORTFOLIO PAGE:\n${p.text}`].filter(Boolean).join('\n\n');
}

export async function cvStatus() {
  const up = (await load().catch(() => null))?.docs.find(d => d.kind === 'cv');
  return up ? `Uploaded ${up.name}, ${up.text.length} characters` : `Read ${(await masterCv()).length} characters (from data/cv or your MASTER CV email)`;
}
