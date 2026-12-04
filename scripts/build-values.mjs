// Roster Map and Trade Trees: site/data/market.json, built from Sleeper records plus the market values fetched by fetch-values.mjs.
// Everything here DESCRIBES: what each roster's players are valued at by an outside market today, and where every traded asset is now.
// Nothing here recommends a move. Defensive players (IDP) and kickers have no market value in the source and are listed without one.
import { readFile, writeFile } from 'node:fs/promises';
const J = async (p) => JSON.parse(await readFile(p, 'utf8')), D = 'site/data/sleeper';
const C = await J('site/data/canonical.json'), idx = await J(`${D}/index.json`), players = await J(`${D}/players.json`);
// What the league itself knows about a player the market does not price (defence, kickers): his position rank and points this season, in this league's scoring.
let RK = {}; try { const R = await J('site/data/ranks.json'), ks = Object.keys(R.weeks).map(Number).sort((a, b) => a - b); RK = R.weeks[ks[ks.length - 1]] || {}; } catch (e) {}
const lg = (pid) => (RK[pid] ? { rk: RK[pid][0], pts: RK[pid][1] } : {});
let M = null; try { M = await J('site/data/market/values.json'); } catch (e) {}
const seasons = (idx.seasons || []).map((s) => String(s.season ?? s)).sort(), cur = String(C.season);
const norm = (s) => String(s || '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, '').replace(/[^a-z]/g, '');
const P = (pid) => players[pid] || {}, nameOf = (pid) => P(pid).full_name || (P(pid).first_name ? `${P(pid).first_name} ${P(pid).last_name}` : `Player ${pid}`), posOf = (pid) => P(pid).position || (P(pid).fantasy_positions || [])[0] || '';
const mv = (pid) => { if (!M) return null; const r = M.players[pid] || M.by_name[norm(nameOf(pid)) + '|' + posOf(pid)]; return r || null; };
const val = (pid) => { const r = mv(pid); return r ? r.v : null; }, age = (pid) => { const r = mv(pid); return r && r.age != null ? r.age : (P(pid).age ?? null); };
const ids = C.franchises.map((f) => f.roster_id), F = Object.fromEntries(C.franchises.map((f) => [f.roster_id, f]));
const rostersNow = await J(`${D}/seasons/${cur}/rosters.json`), where = {}; for (const r of rostersNow) for (const pid of r.players || []) where[pid] = r.roster_id;
// ---- pick values: the source prices next year's picks as Early / Mid / Late and later years by round only ----
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th'];
const tier = (rid) => { const s = F[rid] ? 13 - F[rid].seed : 6; return s <= 4 ? 'Early' : s <= 8 ? 'Mid' : 'Late'; };
const pickVal = (season, round, orig) => { if (!M || round > 5) return { v: null, as: null }; const y = Number(season), nxt = Number(cur) + 1; const tries = y === nxt ? [`${y} ${tier(orig)} ${ORD[round]}`, `${y} ${ORD[round]}`] : y === nxt + 1 ? [`${y} ${ORD[round]}`] : [`${nxt + 1} ${ORD[round]}`]; for (const k of tries) if (M.picks[k] != null) return { v: M.picks[k], as: k }; return { v: null, as: null }; };
// ---- rosters ----
const teams = {}; for (const r of rostersNow) { const f = F[r.roster_id]; if (!f) continue; const st = new Set(r.starters || []), tx = new Set(r.taxi || []), ir = new Set(r.reserve || []);
  const roster = (r.players || []).map((pid) => ({ id: pid, n: nameOf(pid), pos: posOf(pid), t: P(pid).team || '', age: age(pid), v: val(pid), ...(val(pid) == null ? lg(pid) : {}), s: st.has(pid) ? 'starter' : tx.has(pid) ? 'taxi' : ir.has(pid) ? 'ir' : 'bench' })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
  const picks = (f.future_picks || []).map((p) => { const pv = pickVal(p.season, p.round, p.original_roster); return { y: p.season, rd: p.round, orig: p.original_roster, v: pv.v, as: pv.as }; }).sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
  const valued = roster.filter((p) => p.v != null), pv = valued.reduce((a, p) => a + p.v, 0), kv = picks.reduce((a, p) => a + (p.v || 0), 0);
  const wa = pv ? valued.reduce((a, p) => a + (p.age ?? 0) * p.v, 0) / pv : null, by = {}; for (const p of valued) by[p.pos] = (by[p.pos] || 0) + p.v;
  teams[r.roster_id] = { players_value: pv, picks_value: kv, total: pv + kv, age: wa == null ? null : Math.round(wa * 10) / 10, by_pos: by, valued: valued.length, unvalued: roster.length - valued.length, roster, picks }; }
const rank = (key, dir = -1) => { const o = ids.filter((i) => teams[i] && teams[i][key] != null).sort((a, b) => dir * (teams[a][key] - teams[b][key])); o.forEach((i, n) => { teams[i][key + '_rank'] = n + 1; }); };
rank('total'); rank('players_value'); rank('picks_value'); rank('age', 1);
// ---- trade trees ----
const S = {}; for (const y of seasons) { const d = `${D}/seasons/${y}`; S[y] = { rosters: await J(`${d}/rosters.json`), tx: await J(`${d}/transactions.json`).catch(() => ({})) }; }
const DR = {}; for (const y of seasons) { const dp = await J(`${D}/seasons/${y}/draft_picks.json`).catch(() => ({})), dr = await J(`${D}/seasons/${y}/drafts.json`).catch(() => []), d0 = (Array.isArray(dr) ? dr : [])[0]; if (d0 && y !== seasons[0]) DR[y] = { slot_to_roster: d0.slot_to_roster_id || Object.fromEntries(Object.entries(d0.draft_order || {}).map(([u, sl]) => [sl, (S[y].rosters.find((r) => r.owner_id === u) || {}).roster_id])), picks: dp[d0.draft_id] || [] }; }
const raw = [], seen = new Set(); for (const y of seasons) for (const [w, list] of Object.entries(S[y].tx)) for (const t of list || []) { if (t.type !== 'trade' || t.status !== 'complete' || seen.has(t.transaction_id)) continue; seen.add(t.transaction_id); raw.push({ ...t, y: Number(y), w: t.leg || Number(w), at: t.status_updated || t.created }); }
raw.sort((a, b) => a.at - b.at);
// where a player went after a given trade: the next trade that moved him away from the side that received him
const nextMove = (pid, rid, after) => raw.find((t) => t.at > after && (t.drops || {})[pid] === rid && (t.adds || {})[pid] != null);
const nextPick = (p, rid, after) => raw.find((t) => t.at > after && (t.draft_picks || []).some((q) => String(q.season) === String(p.season) && q.round === p.round && q.roster_id === p.roster_id && q.previous_owner_id === rid));
const pNow = (pid, rid, at) => { const w = where[pid], nx = nextMove(pid, rid, at); if (w === rid && !nx) return { st: 'kept' }; if (nx) return { st: 'traded', to: nx.adds[pid], via: nx.transaction_id, y: nx.y, w: nx.w, now: w ?? null }; return w != null ? { st: 'elsewhere', now: w } : { st: 'released' }; };
const trades = raw.map((t) => { const sides = {}; for (const rid of t.roster_ids) sides[rid] = [];
  for (const [pid, rid] of Object.entries(t.adds || {})) if (sides[rid]) sides[rid].push({ k: 'player', id: pid, n: nameOf(pid), pos: posOf(pid), v: val(pid), ...(val(pid) == null ? lg(pid) : {}), ...pNow(pid, rid, t.at) });
  for (const p of t.draft_picks || []) { const sd = sides[p.owner_id]; if (!sd) continue; const lab = `${p.season} round ${p.round}`, own = p.roster_id !== p.owner_id && F[p.roster_id] ? F[p.roster_id].manager : null, a = { k: 'pick', label: lab, orig: p.roster_id, via_name: own };
    const dr = DR[String(p.season)], nx = nextPick(p, p.owner_id, t.at);
    if (nx) { const q = nx.draft_picks.find((q) => String(q.season) === String(p.season) && q.round === p.round && q.roster_id === p.roster_id && q.previous_owner_id === p.owner_id); Object.assign(a, { st: 'traded', to: q.owner_id, via: nx.transaction_id, y: nx.y, w: nx.w }); }
    if (dr) { const slot = Object.entries(dr.slot_to_roster || {}).find(([, r]) => r === p.roster_id), pk = slot && dr.picks.find((k) => k.round === p.round && k.draft_slot === +slot[0]);
      if (pk) { a.became = { id: pk.player_id, n: nameOf(pk.player_id), pos: posOf(pk.player_id), no: `${pk.round}.${String(pk.draft_slot).padStart(2, '0')}`, by: pk.roster_id, now: where[pk.player_id] ?? null }; a.v = val(pk.player_id); if (a.v == null) Object.assign(a.became, lg(pk.player_id)); if (!a.st) a.st = pk.roster_id === p.owner_id ? 'used' : 'traded'; }
      else if (!a.st) a.st = 'unknown'; }
    else { const pv = pickVal(p.season, p.round, p.roster_id); a.v = pv.v; a.as = pv.as; if (!a.st) a.st = 'held'; }
    sd.push(a); }
  const [a, b] = t.roster_ids, tot = (rid) => sides[rid].reduce((s, x) => s + (x.v || 0), 0), unv = (rid) => sides[rid].filter((x) => x.v == null).length;
  return { id: t.transaction_id, y: t.y, w: t.w, at: t.at, rosters: t.roster_ids, sides, value: Object.fromEntries(t.roster_ids.map((r) => [r, tot(r)])), unvalued: Object.fromEntries(t.roster_ids.map((r) => [r, unv(r)])) }; }).filter((t) => t.rosters.length >= 2).reverse();
await writeFile('site/data/market.json', JSON.stringify({ generated_at: C.generated_at, season: C.season, available: !!M, source: M ? { name: M.source, url: M.source_url, basis: M.basis, date: M.scrape_date } : null, teams, trades }));
console.log(`market.json: ${M ? 'values dated ' + M.scrape_date : 'NO market values'}, ${Object.keys(teams).length} rosters, ${trades.length} trades`);
