// Market values for the Roster Map and Trade Trees pages. Source: DynastyProcess open data (github.com/dynastyprocess/data),
// a public repository "for the purpose of supporting apps and developers", refreshed weekly from FantasyPros expert consensus rankings.
// KeepTradeCut is NOT used: its FAQ and terms forbid scraping its values and reproducing them in other tools.
// The values describe a market. Nothing on the site turns them into advice.
// A failed download is not an error: the last committed site/data/market/values.json stays in place.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const BASE = 'https://raw.githubusercontent.com/dynastyprocess/data/master/files/';
const csv = (t) => { const rows = []; let row = [], cur = '', q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (ch !== '\r') cur += ch; } if (cur || row.length) { row.push(cur); rows.push(row); } const h = rows.shift(); return rows.filter((r) => r.length === h.length).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
const get = async (f) => { const r = await fetch(BASE + f, { headers: { 'user-agent': 'nyc-dynasty-league-site' } }); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.text(); };
const norm = (s) => String(s || '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, '').replace(/[^a-z]/g, '');
try {
  const [vals, ids] = [csv(await get('values.csv')), csv(await get('db_playerids.csv'))];
  const fp2sl = {}, birth = {}; for (const r of ids) if (r.sleeper_id && r.sleeper_id !== 'NA') { if (r.fantasypros_id && r.fantasypros_id !== 'NA') fp2sl[r.fantasypros_id] = r.sleeper_id; if (r.birthdate && r.birthdate !== 'NA') birth[r.sleeper_id] = r.birthdate; }
  const num = (x) => (x === 'NA' || x === '' || x == null ? null : Number(x));
  const players = {}, byName = {}, picks = {}; let date = null;
  for (const r of vals) { date = r.scrape_date || date; const v = num(r.value_1qb); if (v == null) continue;
    if (r.pos === 'PICK') { picks[r.player] = v; continue; }
    const rec = { n: r.player, pos: r.pos, v, age: num(r.age), ecr: num(r.ecr_1qb) }; const sid = fp2sl[r.fp_id]; if (sid) players[sid] = rec; byName[norm(r.player) + '|' + r.pos] = rec; }
  if (Object.keys(players).length < 150) throw new Error(`only ${Object.keys(players).length} players matched to Sleeper ids`);
  await mkdir('site/data/market', { recursive: true });
  await writeFile('site/data/market/values.json', JSON.stringify({ source: 'DynastyProcess open data', source_url: 'https://github.com/dynastyprocess/data', basis: 'FantasyPros dynasty expert consensus rankings, converted to trade values by DynastyProcess; 1QB values', scrape_date: date, fetched_at: new Date().toISOString(), players, by_name: byName, picks }));
  console.log(`market values: ${Object.keys(players).length} players, ${Object.keys(picks).length} pick values, dated ${date}`);
} catch (e) { let have = false; try { await readFile('site/data/market/values.json'); have = true; } catch (x) {} console.log(`market values not refreshed (${e.message}); ${have ? 'keeping the last copy' : 'no copy yet: the Roster Map and Trade Trees pages will say values are unavailable'}`); }
