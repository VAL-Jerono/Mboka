// The facts the agent may use: the emailed MASTER CV plus the portfolio page.
import { masterCv } from './mail.js';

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

export async function profile() {
  const [cv, p] = await Promise.all([masterCv(), portfolio()]);
  return p.text ? `${cv}\n\nPORTFOLIO PAGE:\n${p.text}` : cv;
}
