// Tries each configured model provider in turn; one with spare quota answers.
const wait = ms => new Promise(r => setTimeout(r, ms));
const PRESETS = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash', max: 0 },
  groq: { url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', max: 6000 } // free plan allows few tokens per minute
};
export const used = {};
const cooling = new Map(); // provider name -> time it may be tried again

export function providers() {
  const list = [];
  if (process.env.LLM_API_KEY) list.push({ name: 'custom', key: process.env.LLM_API_KEY, url: process.env.LLM_BASE_URL, model: process.env.LLM_MODEL, max: +process.env.LLM_MAX_INPUT_TOKENS || 0 });
  for (const [name, p] of Object.entries(PRESETS)) {
    const K = name.toUpperCase(), key = process.env[`${K}_API_KEY`];
    if (key) list.push({ name, key, url: process.env[`${K}_BASE_URL`] || p.url, model: process.env[`${K}_MODEL`] || p.model, max: +process.env[`${K}_MAX_INPUT_TOKENS`] || p.max });
  }
  const order = (process.env.LLM_ORDER || '').split(',').map(s => s.trim()).filter(Boolean);
  const rank = n => order.includes(n) ? order.indexOf(n) : 99;
  return list.sort((a, b) => rank(a.name) - rank(b.name));
}

async function call(p, system, user) {
  const r = await fetch(`${p.url}/chat/completions`, {
    method: 'POST', signal: AbortSignal.timeout(+process.env.LLM_TIMEOUT_MS || 60000),
    headers: { authorization: `Bearer ${p.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: p.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
  });
  if (!r.ok) {
    const body = await r.text(), e = new Error(`${r.status} ${body.slice(0, 120)}`);
    const retry = +r.headers.get('retry-after');
    e.cool = r.status === 429 ? (/day|daily/i.test(body) ? 3600000 : Math.min((retry || 20) * 1000, 600000))
      : [401, 403].includes(r.status) ? 3600000 : r.status === 413 ? 0 : 60000;
    throw e;
  }
  const out = (await r.json()).choices[0].message.content;
  try { return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); }
  catch { const e = new Error('reply was not valid JSON'); e.cool = 0; throw e; }
}

export async function ask(system, user) {
  const list = providers(), size = Math.ceil((system.length + user.length) / 4), why = [];
  if (!list.length) throw new Error('No model key set: add GEMINI_API_KEY or GROQ_API_KEY');
  const fits = list.filter(p => !p.max || size <= p.max);
  if (fits.length < list.length) why.push(`skipped for size (about ${size} tokens): ${list.filter(p => !fits.includes(p)).map(p => p.name)}`);
  for (let round = 0; round < 2; round++) {
    for (const p of fits) {
      if ((cooling.get(p.name) || 0) > Date.now()) continue;
      try { const out = await call(p, system, user); used[p.name] = (used[p.name] || 0) + 1; return out; }
      catch (e) { why.push(`${p.name}: ${e.message}`); cooling.set(p.name, Date.now() + (e.cool ?? 60000)); }
    }
    const soon = Math.min(...fits.map(p => (cooling.get(p.name) || 0) - Date.now()));
    if (round === 0 && soon > 0 && soon <= 30000) await wait(soon + 500); else break;
  }
  throw new Error(`No model could answer. ${why.join(' | ')}`);
}
