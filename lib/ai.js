// Tries each configured model provider in turn; one with spare quota answers.
const wait = ms => new Promise(r => setTimeout(r, ms));
const PRESETS = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash', max: 0 },
  groq: { url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', max: 6000 } // free plan allows few tokens per minute
};
export const used = {};
export const spent = {}; // tokens per provider: { in, out }, read from each reply's usage block
const cooling = new Map(); // provider name -> time it may be tried again
const refused = new Map(); // provider name -> request fields it rejected (temperature, response_format)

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

// One request. Asks for JSON mode and a temperature; if a provider rejects either field, drops it and retries.
async function call(p, messages, o = {}) {
  const drop = refused.get(p.name) || new Set();
  for (let attempt = 0; attempt < 3; attempt++) {
    const body = { model: p.model, messages };
    if (o.temperature != null && !drop.has('temperature')) body.temperature = o.temperature;
    if (o.json !== false && !drop.has('response_format')) body.response_format = { type: 'json_object' };
    const r = await fetch(`${p.url}/chat/completions`, {
      method: 'POST', signal: AbortSignal.timeout(+process.env.LLM_TIMEOUT_MS || 60000),
      headers: { authorization: `Bearer ${p.key}`, 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    if (!r.ok) {
      const text = await r.text();
      const field = r.status === 400 && ['temperature', 'response_format'].find(f => !drop.has(f) && text.includes(f));
      if (field) { drop.add(field); refused.set(p.name, drop); continue; }
      const e = new Error(`${r.status} ${text.slice(0, 120)}`);
      const retry = +r.headers.get('retry-after');
      e.cool = r.status === 429 ? (/day|daily/i.test(text) ? 3600000 : Math.min((retry || 20) * 1000, 600000))
        : [401, 403].includes(r.status) ? 3600000 : r.status === 413 ? 0 : 60000;
      throw e;
    }
    const data = await r.json(), u = data.usage;
    if (u) { const s = spent[p.name] ||= { in: 0, out: 0 }; s.in += u.prompt_tokens || 0; s.out += u.completion_tokens || 0; }
    const out = data.choices[0].message.content;
    try { return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); }
    catch { const e = new Error('reply was not valid JSON'); e.cool = 0; throw e; }
  }
  throw Object.assign(new Error('provider rejected the request fields'), { cool: 60000 });
}

// A tiny schema check: shape({ fit: 'number', keywords: 'array' }) returns a function that lists problems.
// Numeric strings are converted in place, because models often reply "72" for 72.
export const shape = spec => out => Object.entries(spec).flatMap(([k, t]) => {
  let v = out?.[k];
  if (t === 'number' && typeof v === 'string' && v.trim() !== '' && !isNaN(v)) v = out[k] = +v;
  const ok = t === 'array' ? Array.isArray(v) : t === 'object' ? v && typeof v === 'object' && !Array.isArray(v) : typeof v === t;
  return ok ? [] : [`"${k}" must be ${t === 'array' ? 'an array' : 'a ' + t}`];
});

// Per-request cost: take a snapshot before work and diff it afterwards.
export const snapshot = () => ({ calls: Object.values(used).reduce((n, v) => n + v, 0), tokens: Object.values(spent).reduce((n, v) => n + v.in + v.out, 0) });
export const since = s => { const n = snapshot(); return { calls: n.calls - s.calls, tokens: n.tokens - s.tokens }; };

// o.temperature: low for scoring and checking, higher for writing. o.history: earlier chat turns (Level 2).
// o.check: returns a list of problems; the model gets one chance to repair its reply before the next provider is tried.
export async function ask(system, user, o = {}) {
  const messages = [{ role: 'system', content: system }, ...(o.history || []), { role: 'user', content: user }];
  const list = providers(), size = Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4), why = [];
  if (!list.length) throw new Error('No model key set: add GEMINI_API_KEY or GROQ_API_KEY');
  const fits = list.filter(p => !p.max || size <= p.max);
  if (fits.length < list.length) why.push(`skipped for size (about ${size} tokens): ${list.filter(p => !fits.includes(p)).map(p => p.name)}`);
  for (let round = 0; round < 2; round++) {
    for (const p of fits) {
      if ((cooling.get(p.name) || 0) > Date.now()) continue;
      try {
        let out = await call(p, messages, o);
        const bad = o.check?.(out) || [];
        if (bad.length) {
          out = await call(p, [...messages, { role: 'assistant', content: JSON.stringify(out) }, { role: 'user', content: `Problems: ${bad.join('; ')}. Reply again with corrected JSON only.` }], o);
          const still = o.check(out);
          if (still.length) throw Object.assign(new Error(`reply failed checks: ${still.join('; ')}`), { cool: 0 });
        }
        used[p.name] = (used[p.name] || 0) + 1; return out;
      } catch (e) { why.push(`${p.name}: ${e.message}`); cooling.set(p.name, Date.now() + (e.cool ?? 60000)); }
    }
    const soon = Math.min(...fits.map(p => (cooling.get(p.name) || 0) - Date.now()));
    if (round === 0 && soon > 0 && soon <= 30000) await wait(soon + 500); else break;
  }
  throw new Error(`No model could answer. ${why.join(' | ')}`);
}
