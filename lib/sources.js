const strip = s => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const get = url => fetch(url, { headers: { 'user-agent': 'job-agent' }, signal: AbortSignal.timeout(15000) });
const item = (id, title, text) => ({ id, title: strip(title), text: strip(text).slice(0, 12000) });

const APIS = [
  ['https://remotive.com/api/remote-jobs?limit=50', d => d.jobs.map(j => item(j.url, j.title, `${j.title} at ${j.company_name}. ${j.candidate_required_location}. ${j.description} ${j.url}`))],
  ['https://www.arbeitnow.com/api/job-board-api', d => d.data.map(j => item(j.url, j.title, `${j.title} at ${j.company_name}. ${j.location}. ${j.description} ${j.url}`))],
  ['https://jobicy.com/api/v2/remote-jobs?count=50', d => d.jobs.map(j => item(j.url, j.jobTitle, `${j.jobTitle} at ${j.companyName}. ${j.jobGeo}. ${j.jobDescription} ${j.url}`))]
];

export async function webJobs() {
  const feeds = (process.env.RSS_FEEDS || '').split(',').map(s => s.trim()).filter(Boolean);
  const tasks = [
    ...APIS.map(async ([url, map]) => map(await (await get(url)).json())),
    ...feeds.map(async url => [...(await (await get(url)).text()).matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, x]) => {
      const tag = t => x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1];
      return item(strip(tag('link')), tag('title'), `${tag('title')} ${tag('content:encoded') || tag('description')} ${tag('link')}`);
    }))
  ];
  const names = [...APIS.map(a => new URL(a[0]).hostname), ...feeds.map(u => new URL(u).hostname)];
  const res = await Promise.allSettled(tasks);
  const words = (process.env.KEYWORDS || 'data,analyst').split(',').map(w => new RegExp(`\\b${w.trim()}\\b`, 'i'));
  // interleave sources so one board does not use up the daily limit
  const report = [];
  const lists = res.map((r, i) => {
    const all = r.value || [], hit = all.filter(j => words.some(w => w.test(j.title))).map(j => ({ ...j, source: names[i] }));
    report.push({ source: names[i], ok: r.status === 'fulfilled' ? 'yes' : r.reason.message, fetched: all.length, matched: hit.length });
    return hit;
  });
  const out = [];
  for (let i = 0; lists.some(l => i < l.length); i++) lists.forEach(l => l[i] && out.push(l[i]));
  return { jobs: out, report };
}
