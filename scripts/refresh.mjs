// Refreshes data.json for the Knoch Match Day Line Up from PA-Wrestling.com.
// Runs in GitHub Actions. By default it only scrapes when Knoch has a dual meet
// TOMORROW (America/New_York). Set FORCE=1 to scrape regardless.
import { JSDOM } from 'jsdom';
import { writeFileSync } from 'node:fs';

const B = 'https://www.pa-wrestling.com/hs/';
const UA = 'Mozilla/5.0 (Knoch wrestling coaches lineup app; low-volume, day-before-meet refresh)';
const KNOWN = { 'Hampton': 'hampton', 'Highlands': 'highlands', 'Burrell': 'burrell', 'Slippery Rock': 'slipperyrock', 'West Shamokin': 'westshamokin', 'Valley': 'valley', 'Riverview': 'riverview' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(u) {
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(45000) });
      if (r.ok) { await sleep(700); return await r.text(); }
      console.log(`HTTP ${r.status} ${u}`);
    } catch (e) { console.log(`retry ${u}: ${e.message}`); }
    await sleep(3000);
  }
  throw new Error('fetch failed ' + u);
}
const dom = t => new JSDOM(t).window.document;
const txt = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const short = t => ((t.match(/document\.title\s*=\s*"PA-Wrestling\.com : (.+?) Boys Wrestling/) || [])[1] || '').trim();

// Dates in Eastern time
const nowNY = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
const ymd = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const sy = nowNY.getMonth() >= 6 ? nowNY.getFullYear() : nowNY.getFullYear() - 1;
const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const ymdOf = s => { const m = s.match(/([A-Z][a-z]{2})\s+(\d+)/); if (!m) return 0; const mo = MON[m[1]]; return (mo >= 7 ? sy : sy + 1) * 10000 + mo * 100 + (+m[2]); };
const tomorrow = ymd(new Date(nowNY.getTime() + 864e5));

let d7 = null;
async function slugFor(name) {
  if (KNOWN[name]) return KNOWN[name];
  if (!d7) { const d = dom(await get(B + 'district7/')); d7 = new Set([...d.querySelectorAll('a')].map(a => ((a.getAttribute('href') || '').match(/teams\/([^\/]+)\//) || [])[1]).filter(Boolean)); }
  const d = dom(await get(B + 'teams/' + name[0].toLowerCase() + '/')); const c = [];
  d.querySelectorAll('a').forEach(a => {
    const m = (a.getAttribute('href') || '').match(/hs\/teams\/([^\/]+)\/roster\.htm/);
    if (m) { const row = txt(a.closest('tr,li,div') || a).replace(/\s*Schedule \| Roster \| Stats.*/, '').trim(); if (row === name || row.startsWith(name + ' ')) c.push(m[1]); }
  });
  const u = [...new Set(c)]; const pick = u.find(s => d7.has(s)) || u[0] || null;
  console.log(`resolved ${name} -> ${pick} (of ${u.join('/')})`); return pick;
}

// ---- schedule ----
const sd = dom(await get(B + 'teams/knoch/schedule.htm'));
const rows = [...sd.querySelectorAll('tr')].filter(tr => tr.querySelectorAll('td').length >= 3 && !tr.querySelector('tr'));

// Day-before check
if (process.env.FORCE !== '1') {
  let dateCell = '', hit = [];
  for (const tr of rows) {
    const td = tr.querySelectorAll('td'); const d0 = txt(td[0]); if (d0) dateCell = d0; else continue;
    if (/tournament_stats_full/.test(td[1].innerHTML)) continue;
    if (ymdOf(d0) === tomorrow) hit.push(txt(td[1]));
  }
  if (!hit.length) { console.log(`No dual meet tomorrow (${tomorrow}); nothing to do.`); process.exit(0); }
  console.log('Dual meet tomorrow:', hit.join(' | '));
}

const sched = []; let date = '', cur = null;
for (const tr of rows) {
  const td = tr.querySelectorAll('td'); const d0 = txt(td[0]); if (d0) date = d0;
  const c = td[1]; const html = c.innerHTML; const res = txt(td[2]);
  if (/tournament_stats_full/.test(html)) { cur = null; continue; }
  const mt = html.match(/dual_meet_tournament\.htm\?id=(\d+)/);
  const first = (c.childNodes[0]?.textContent || '').trim();
  if (mt) {
    const dd = dom(await get(B + 'teams/knoch/dual_meet_tournament.htm?id=' + mt[1]));
    const opps = [...new Set([...dd.querySelectorAll('a')].map(a => ((a.getAttribute('href') || '').match(/teams\/([^\/]+)\//) || [])[1]).filter(s => s && s !== 'knoch'))];
    const tm = (res.match(/\d{1,2}:\d{2}/) || [''])[0];
    cur = { ymd: ymdOf(date), date: date.replace('.', ''), label: first + (tm ? ' · ' + tm : ''), opps, w: 0, l: 0 }; sched.push(cur); continue;
  }
  if (!d0 && cur && /^vs\./.test(txt(c))) { if (/^W/.test(res)) cur.w++; else if (/^L/.test(res)) cur.l++; continue; }
  if (!d0) continue; cur = null;
  const away = /^at\s+/.test(first); const name = first.replace(/^(at|vs\.?)\s+/, '').trim(); if (!name) continue;
  const slug = await slugFor(name); const tm = (res.match(/\d{1,2}:\d{2}/) || [''])[0];
  sched.push({ ymd: ymdOf(date), date: date.replace('.', ''), label: (away ? 'at ' : 'vs ') + name + (tm ? ' · ' + tm : ''), opps: slug ? [slug] : [], result: /^[WLT]\s*\d/.test(res) ? res : '' });
}
const cutoff = ymd(new Date(nowNY.getTime() - 3 * 864e5));
for (const s of sched) {
  if ('w' in s) { if (s.w + s.l) s.result = 'Went ' + s.w + '-' + s.l; delete s.w; delete s.l; }
  if (!s.result) delete s.result;
  if (s.ymd < cutoff) s.opps = [];
}

// ---- teams ----
const slugs = ['knoch', ...new Set(sched.flatMap(s => s.opps))]; const teams = {};
const cells = tr => [...tr.querySelectorAll('td')].map(txt);
for (const s of slugs) {
  try {
    const rt = await get(B + 'teams/' + s + '/roster.htm'); const r = dom(rt);
    const tb = [...r.querySelectorAll('table')].filter(x => /Weight\(s\)/.test(x.textContent)).pop();
    const ros = tb ? [...tb.querySelectorAll('tr')].filter(tr => !tr.querySelector('table')).map(cells).filter(c => c.length === 4 && c[1] && c[1] !== 'Name') : [];
    const stt = dom(await get(B + 'teams/' + s + '/statistics.htm'));
    const tb2 = [...stt.querySelectorAll('table')].filter(x => /W%/.test(x.textContent)).pop();
    const stats = {};
    if (tb2) [...tb2.querySelectorAll('tr')].filter(tr => !tr.querySelector('table')).map(cells).filter(c => c.length >= 6 && c[1] && c[1] !== 'Name' && !/TOTAL/.test(c.join(' '))).forEach(c => stats[c[1]] = [+c[2] || 0, +c[3] || 0, +c[4] || 0]);
    const sc = await get(B + 'teams/' + s + '/schedule.htm');
    const m = sc.replace(/<[^>]+>/g, ' ').match(/Record:\s*(\d+)-(\d+)/);
    const rec = m && !(m[1] === '0' && m[2] === '0') ? m[1] + '-' + m[2] : '';
    const seen = new Set();
    const ws = ros.map(([g, n, , w]) => { seen.add(n); const x = stats[n] || [0, 0, 0]; return [n, g, (w.match(/\d+/g) || []).join(' '), x[0], x[1], x[2]]; });
    for (const n in stats) if (!seen.has(n)) ws.push([n, '', '', ...stats[n]]);
    teams[s] = { name: short(rt) || s, rec, wrestlers: ws };
    console.log(`${s}: ${ws.length} wrestlers ${rec}`);
  } catch (e) { console.log(`team ${s}: ${e.message}`); }
}

// ---- sanity + write ----
if (!teams.knoch || teams.knoch.wrestlers.length < 10 || Object.keys(teams).length < 2 || !sched.length) {
  console.error('Sanity check failed; keeping existing data.json'); process.exit(1);
}
const pad = n => String(n).padStart(2, '0'); const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const h = nowNY.getHours(), ap = h >= 12 ? 'PM' : 'AM';
const out = {
  asOf: `${MN[nowNY.getMonth()]} ${nowNY.getDate()}, ${nowNY.getFullYear()} ${(h % 12) || 12}:${pad(nowNY.getMinutes())} ${ap}`,
  stamp: `${nowNY.getFullYear()}${pad(nowNY.getMonth() + 1)}${pad(nowNY.getDate())}${pad(h)}${pad(nowNY.getMinutes())}`,
  teams, schedule: sched
};
writeFileSync('data.json', JSON.stringify(out));
console.log(`Wrote data.json: ${Object.keys(teams).length} teams, ${sched.length} meets, as of ${out.asOf}`);
