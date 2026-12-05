// League Lab: hindsight analysis built from the same raw Sleeper files as everything else. Output: site/data/lab.json
// Everything here DESCRIBES what happened. Nothing in this file says what a manager should do next.
// Sections: backtest (how the playoff model's game calls have fared), elo (a rating after every game since 2022), multiverse (this season's
// scores against every schedule), luck (wins against all-play expectation), bench (scored v best possible lineup), ballot (evidence for the
// draft-day votes). Franchises are followed by roster_id, which Sleeper keeps when a league renews.
import { readFile, writeFile } from 'node:fs/promises';
const J = async (p) => JSON.parse(await readFile(p, 'utf8')), D = 'site/data/sleeper';
const C = await J('site/data/canonical.json'), idx = await J(`${D}/index.json`), players = await J(`${D}/players.json`);
const seasons = (idx.seasons || []).map((s) => String(s.season ?? s)).sort(), cur = String(C.season);
const S = {}; for (const y of seasons) { const d = `${D}/seasons/${y}`; S[y] = { league: await J(`${d}/league.json`), rosters: await J(`${d}/rosters.json`), mu: await J(`${d}/matchups.json`), tx: await J(`${d}/transactions.json`).catch(() => ({})) }; }
const ids = C.franchises.map((f) => f.roster_id), r2 = (x) => Math.round(x * 100) / 100, r1 = (x) => Math.round(x * 10) / 10;
// completed weeks of a season: every week for past seasons, weeks through canonical.through_week for the current one
const doneWeeks = (y) => Object.keys(S[y].mu).map(Number).filter((w) => (y !== cur || w <= C.through_week) && (S[y].mu[w] || []).some((m) => (m.points || 0) > 0)).sort((a, b) => a - b);
const pws = (y) => S[y].league.settings.playoff_week_start;
const pairs = (ms) => { const by = {}; for (const m of ms) if (m.matchup_id) (by[m.matchup_id] ||= []).push(m); return Object.values(by).filter((p) => p.length === 2); };
const phi = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = 1 - d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z >= 0 ? p : 1 - p; };
const sdOf = (a) => { if (a.length < 2) return 0; const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };

// ---- backtest: the playoff model's own game formula (assets/sim.js modelOf/winChance), applied before each regular-season game from Week 7 on ----
const bt = { games: 0, fav: 0, brier: 0, buckets: [[.5, .6], [.6, .7], [.7, .8], [.8, 1.01]].map(([lo, hi]) => ({ lo, hi, n: 0, p: 0, won: 0 })), seasons: [] };
for (const y of seasons) { const sc = {}, all = []; let n = 0;
  for (const w of doneWeeks(y).filter((w) => w < pws(y))) { const ms = S[y].mu[w];
    if (w >= 7) for (const [a, b] of pairs(ms)) { const m = (id) => { const s = sc[id] || []; const ppg = s.reduce((x, v) => x + v, 0) / s.length, l3 = s.slice(-3).reduce((x, v) => x + v, 0) / Math.min(3, s.length), lsd = sdOf(all), sd = sdOf(s); return { mu: 0.7 * ppg + 0.3 * l3, sd: Math.max(18, 0.5 * (sd > 0 ? sd : lsd) + 0.5 * lsd) }; };
      const A = m(a.roster_id), B = m(b.roster_id), pa = phi((A.mu - B.mu) / Math.sqrt(A.sd ** 2 + B.sd ** 2)), aWon = a.points > b.points, pf = Math.max(pa, 1 - pa), favWon = (pa >= .5) === aWon;
      bt.games++; n++; if (favWon) bt.fav++; bt.brier += (pa - (aWon ? 1 : 0)) ** 2; const bk = bt.buckets.find((k) => pf >= k.lo && pf < k.hi); bk.n++; bk.p += pf; if (favWon) bk.won++; }
    for (const m of ms) { (sc[m.roster_id] ||= []).push(m.points || 0); all.push(m.points || 0); } }
  if (n) bt.seasons.push(Number(y)); }
const backtest = { games: bt.games, favourite_won: bt.games ? r2(bt.fav / bt.games) : null, brier: bt.games ? Math.round(bt.brier / bt.games * 1000) / 1000 : null, coin_flip_brier: 0.25, seasons: bt.seasons, from_week: 7,
  buckets: bt.buckets.filter((k) => k.n).map((k) => ({ label: `${Math.round(k.lo * 100)}–${Math.min(100, Math.round(k.hi * 100))}%`, games: k.n, said: r2(k.p / k.n), happened: r2(k.won / k.n) })) };

// ---- elo: 1500 start in 2022; winner takes 28 x ln(1 + margin/12) x (1 - expected); a quarter of the way back to 1500 between seasons; playoff and consolation games count ----
const R = Object.fromEntries(ids.map((id) => [id, 1500])), elo = { start: 1500, points: [], seasons: [] };
for (const y of seasons) { if (y !== seasons[0]) for (const id of ids) R[id] = 1500 + 0.75 * (R[id] - 1500); const wks = doneWeeks(y); if (!wks.length) continue;
  elo.seasons.push({ season: Number(y), from: elo.points.length, champion: (C.history.find((h) => String(h.season) === y) || {}).champion_roster ?? null });
  for (const w of wks) { for (const [a, b] of pairs(S[y].mu[w])) { if (a.points === b.points || R[a.roster_id] == null || R[b.roster_id] == null) continue; const [W, Lo] = a.points > b.points ? [a, b] : [b, a], e = 1 / (1 + 10 ** ((R[Lo.roster_id] - R[W.roster_id]) / 400)), d = 28 * Math.log(1 + (W.points - Lo.points) / 12) * (1 - e); R[W.roster_id] += d; R[Lo.roster_id] -= d; }
    elo.points.push({ s: Number(y), w, r: Object.fromEntries(ids.map((id) => [id, Math.round(R[id])])) }); } }

// ---- multiverse (current season, regular season): team A's own scores against team B's schedule; in the week B played A, A plays B ----
const reg = doneWeeks(cur).filter((w) => w < pws(cur)), score = {}, opp = {};
for (const w of reg) { score[w] = {}; opp[w] = {}; for (const m of S[cur].mu[w]) score[w][m.roster_id] = m.points || 0; for (const [a, b] of pairs(S[cur].mu[w])) { opp[w][a.roster_id] = b.roster_id; opp[w][b.roster_id] = a.roster_id; } }
const multiverse = { through_week: reg[reg.length - 1] || 0, wins: {} };
for (const a of ids) { multiverse.wins[a] = {}; for (const b of ids) { let n = 0; for (const w of reg) { let x = opp[w][b]; if (x == null) continue; if (x === a) x = b; if (score[w][a] > score[w][x]) n++; } multiverse.wins[a][b] = n; } }
// ---- luck: regular-season wins minus all-play expected wins (the share of the other eleven a team outscored each week) ----
const luck = { since: Number(seasons[0]), total: {}, by_season: {} };
for (const y of seasons) { const act = {}, exp = {}; for (const w of doneWeeks(y).filter((w) => w < pws(y))) { const ms = S[y].mu[w]; for (const m of ms) { const beat = ms.filter((o) => o.roster_id !== m.roster_id && (m.points || 0) > (o.points || 0)).length; exp[m.roster_id] = (exp[m.roster_id] || 0) + beat / (ms.length - 1); } for (const [a, b] of pairs(ms)) { if (a.points === b.points) continue; const wn = a.points > b.points ? a : b; act[wn.roster_id] = (act[wn.roster_id] || 0) + 1; } }
  luck.by_season[y] = {}; for (const id of ids) { if (exp[id] == null) continue; const v = (act[id] || 0) - exp[id]; luck.by_season[y][id] = { wins: act[id] || 0, expected: r1(exp[id]), luck: r1(v) }; luck.total[id] = r1((luck.total[id] || 0) + v); } }

// ---- bench: points scored against the best legal lineup from everyone on the roster that week (taxi squad and IR included, as in Sleeper's Max PF) ----
const posOf = (pid) => { const p = players[pid]; return p ? ((p.fantasy_positions || [])[0] || p.position || '?') : (/^[A-Z]+$/.test(pid) ? 'DEF' : '?'); }, FLEX = { FLEX: ['RB', 'WR', 'TE'], IDP_FLEX: ['DL', 'LB', 'DB'], SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'], REC_FLEX: ['WR', 'TE'], WRRB_FLEX: ['RB', 'WR'] };
function best(m, slots) { const pool = (m.players || []).map((p) => ({ p, pos: posOf(p), pts: (m.players_points || {})[p] || 0 })).sort((a, b) => b.pts - a.pts), used = new Set(), pick = []; let tot = 0;
  for (const pass of [0, 1]) for (const s of slots) { const flex = FLEX[s]; if (!!flex !== !!pass) continue; const c = pool.find((x) => !used.has(x.p) && (flex ? flex.includes(x.pos) : x.pos === s)); if (c) { used.add(c.p); tot += c.pts; pick.push(c.p); } }
  return { tot, pick }; }
const bench = { eff: {}, weeks: {} };
for (const y of seasons) { const slots = S[y].league.roster_positions.filter((p) => p !== 'BN'), acc = {};
  for (const w of doneWeeks(y)) for (const m of S[y].mu[w]) { if (!m.players_points || !m.starters) continue; const b = best(m, slots), a = (acc[m.roster_id] ||= { pts: 0, best: 0 }); a.pts += m.points || 0; a.best += Math.max(b.tot, m.points || 0);
    if (y === cur && w < pws(y)) { const o = (S[y].mu[w].find((x) => x.matchup_id && x.matchup_id === m.matchup_id && x.roster_id !== m.roster_id) || {}), st = new Set(m.starters.filter((p) => p && p !== '0')), nm = (p) => ((players[p] || {}).full_name || p), pp = (p) => r2((m.players_points || {})[p] || 0);
      (bench.weeks[m.roster_id] ||= []).push({ w, pts: r2(m.points || 0), best: r2(Math.max(b.tot, m.points || 0)), opp: o.roster_id ?? null, opp_pts: r2(o.points || 0), won: (m.points || 0) > (o.points || 0),
        in: b.pick.filter((p) => !st.has(p)).map((p) => ({ n: nm(p), pos: posOf(p), pts: pp(p) })).sort((x, z) => z.pts - x.pts).slice(0, 6), out: [...st].filter((p) => !b.pick.includes(p)).map((p) => ({ n: nm(p), pos: posOf(p), pts: pp(p) })).sort((x, z) => x.pts - z.pts).slice(0, 6) }); } }
  bench.eff[y] = Object.fromEntries(Object.entries(acc).map(([id, a]) => [id, a.best ? Math.round(a.pts / a.best * 1000) / 10 : null])); }

// ---- ballot evidence ----
const curRo = S[cur].rosters, irSlots = S[cur].league.settings.reserve_slots;
const ir = Object.fromEntries(curRo.map((r) => { const tag = (r.players || []).filter((p) => (players[p] || {}).injury_status === 'IR'); return [r.roster_id, { tagged: tag.length, in_slot: (r.reserve || []).length, names: tag.map((p) => (players[p] || {}).full_name || p).slice(0, 8) }]; }));
const trades_by_week = {}; for (const y of seasons) { const t = {}; for (const [w, list] of Object.entries(S[y].tx)) for (const x of list || []) if (x.type === 'trade' && x.status === 'complete') t[x.leg || Number(w)] = (t[x.leg || Number(w)] || 0) + 1; trades_by_week[y] = t; }
const seedOrder = (rows) => { const rec = [...rows].sort((a, b) => b.w - a.w || b.pf - a.pf), top = rec.slice(0, C.playoff_teams - 1), rest = rec.slice(C.playoff_teams - 1), wild = [...rest].sort((a, b) => b.pf - a.pf)[0]; return [...top, wild].map((r) => r.id); };
const fields = []; for (const y of seasons) { const end = pws(y) - 1, wk = doneWeeks(y); if (!wk.includes(end) || !wk.includes(12)) continue; const at = (W) => { const st = {}; for (const w of wk.filter((w) => w <= W)) { for (const m of S[y].mu[w]) { (st[m.roster_id] ||= { id: m.roster_id, w: 0, pf: 0 }).pf += m.points || 0; } for (const [a, b] of pairs(S[y].mu[w])) { if (a.points !== b.points) st[(a.points > b.points ? a : b).roster_id].w++; } } return seedOrder(Object.values(st)); };
  const a = at(12), b = at(end); fields.push({ season: Number(y), end_week: end, after_12: a, final: b, dropped: a.filter((x) => !b.includes(x)), entered: b.filter((x) => !a.includes(x)) }); }
const ballot = { ir_slots: irSlots, ir, ir_as_of: C.generated_at, trades_by_week, deadline_week: S[cur].league.settings.trade_deadline, fields };

// ================= part 2: positions, talent, draft, waivers, trades, weekly scores =================
// Replacement level: the 20th-percentile score among all starts at a position in a season. Value ("points above replacement") counts only weeks a player was started.
const POSN = ['QB', 'RB', 'WR', 'TE', 'K', 'DL', 'LB', 'DB'], starts = {}, repl = {}; // starts[y] = [{w, rid, pid, pos, pts}]
for (const y of seasons) { starts[y] = []; for (const w of doneWeeks(y)) for (const m of S[y].mu[w]) (m.starters || []).forEach((pid, i) => { if (pid && pid !== '0') starts[y].push({ w, rid: m.roster_id, pid, pos: posOf(pid), pts: (m.starters_points || [])[i] ?? (m.players_points || {})[pid] ?? 0 }); });
  repl[y] = {}; for (const p of POSN) { const a = starts[y].filter((x) => x.pos === p).map((x) => x.pts).sort((x, z) => x - z); repl[y][p] = a.length ? a[Math.floor(a.length * 0.2)] : 0; } }
const par = (x, y) => x.pts - (repl[y][x.pos] ?? 0), nameOf = (pid) => (players[pid] || {}).full_name || pid;
// ---- position by position (current season, regular season): starter points a week at each position, against the league average ----
const regCur = new Set(reg), dna = { avg: {}, teams: {} }, nW = reg.length || 1;
for (const id of ids) { dna.teams[id] = {}; for (const p of POSN) dna.teams[id][p] = r1(starts[cur].filter((x) => x.rid === id && x.pos === p && regCur.has(x.w)).reduce((a, x) => a + x.pts, 0) / nW); }
for (const p of POSN) dna.avg[p] = r1(ids.reduce((a, id) => a + dna.teams[id][p], 0) / ids.length);
// ---- who owns the best players: this season's position ranks (site/data/ranks.json, all NFL players, this league's scoring), tagged with today's roster ----
const ranks = await J('site/data/ranks.json').catch(() => null), owner = {}; for (const r of S[cur].rosters) for (const p of r.players || []) owner[p] = r.roster_id;
const talent = { top: {}, week: null }; if (ranks) { const wk = Object.keys(ranks.weeks).map(Number).sort((a, b) => a - b).pop(), R0 = ranks.weeks[wk] || {}; talent.week = wk;
  for (const p of POSN) { const n = p === 'RB' || p === 'WR' ? 24 : 12; talent.top[p] = Object.entries(R0).map(([pid, v]) => ({ pid, m: /^([A-Z]+)(\d+)$/.exec(v[0]), pts: v[1], all: v[2] })).map((x) => ({ pid: x.pid, rk: x.all && x.all[p] != null ? x.all[p] : (x.m && x.m[1] === p ? +x.m[2] : null), pts: x.pts })).filter((x) => x.rk && x.rk <= n).sort((a, b) => a.rk - b.rk).map((x) => ({ n: nameOf(x.pid), rk: x.rk, pts: r1(x.pts), o: owner[x.pid] ?? null })); } }
// ---- draft audit: every rookie pick since 2023, measured against picks near its slot AT THE SAME POINT IN THEIR CAREERS ----
// A rookie has had one (part) season; a 2023 pick has had four. Comparing their per-season averages directly makes every recent pick look bad.
// So production is split by career year (year 1 = the season he was drafted) and turned into a weekly rate (the current season is only part played).
// Each career year is compared with what picks within four slots produced in THAT career year; the differences are averaged and shown per full season.
const picks = [], fullW = Math.max(...seasons.map((z) => doneWeeks(z).length), 1);
for (const y of seasons) { if (y === seasons[0]) continue; const dp = await J(`${D}/seasons/${y}/draft_picks.json`).catch(() => ({})), list = Object.values(dp)[0] || []; const yrs = seasons.filter((z) => z >= y && doneWeeks(z).length);
  for (const k of list) { let v = 0, st = 0; const rate = yrs.map((z) => { let pz = 0; for (const x of starts[z]) if (x.pid === k.player_id) { pz += par(x, z); st++; } v += pz; return pz / doneWeeks(z).length; });
    picks.push({ y: Number(y), no: k.pick_no, rd: k.round, rid: k.roster_id, n: nameOf(k.player_id), pos: posOf(k.player_id), par: r1(v), starts: st, yrs: yrs.length, rate }); } }
for (const k of picks) { let own = 0, exp = 0; k.rate.forEach((r, i) => { const near = picks.filter((o) => Math.abs(o.no - k.no) <= 4 && o.rate.length > i); own += r; exp += near.reduce((a, o) => a + o.rate[i], 0) / near.length; });
  const n = k.rate.length || 1; k.per = r1(own / n * fullW); k.slot = r1(exp / n * fullW); k.vs = r1(k.per - k.slot); k.rookie = k.y === Number(cur); k.wks = k.rookie ? doneWeeks(cur).length : null; }
for (const k of picks) delete k.rate;
const draftBy = {}; for (const id of ids) { const mine = picks.filter((k) => k.rid === id); const judged = mine.filter((k) => !k.rookie); draftBy[id] = { picks: mine.length, judged: judged.length, rookies: mine.length - judged.length, vs: r1(judged.reduce((a, k) => a + k.vs, 0)), hits: mine.filter((k) => k.par >= 100).length }; } // this year's class is listed but not counted: one part-season is too little
const draft = { picks, by: draftBy, classes: [...new Set(picks.map((k) => k.y))], full_weeks: fullW, basis: 'same career year' };
// ---- waiver wire (current season): every pickup that cost money or started a game, and what it did in the claiming team's lineup ----
const adds = []; for (const [w, list] of Object.entries(S[cur].tx)) for (const t of list || []) if ((t.type === 'waiver' || t.type === 'free_agent') && t.status === 'complete') for (const [pid, rid] of Object.entries(t.adds || {})) { const bid = (t.settings || {}).waiver_bid || 0, wk = t.leg || Number(w); let v = 0, st = 0; for (const x of starts[cur]) if (x.pid === pid && x.rid === rid && x.w >= wk) { v += par(x, cur); st++; } if (bid > 0 || st > 0) adds.push({ w: wk, rid, n: nameOf(pid), pos: posOf(pid), bid, par: r1(v), starts: st }); }
const budget = S[cur].league.settings.waiver_budget || 100, waivers = { budget, adds, by: Object.fromEntries(ids.map((id) => { const m = adds.filter((a) => a.rid === id); return [id, { spent_started: m.filter((a) => a.starts).reduce((x, a) => x + a.bid, 0), spent_never: m.filter((a) => !a.starts).reduce((x, a) => x + a.bid, 0), par: r1(m.reduce((x, a) => x + a.par, 0)) }]; })) };
// ---- trade court: what the players each side received have produced in that side's own lineup since the trade. Picks are listed, not valued. ----
const DRAFTS = {}; for (const y of seasons) { const dp = await J(`${D}/seasons/${y}/draft_picks.json`).catch(() => ({})), dr = await J(`${D}/seasons/${y}/drafts.json`).catch(() => []), d0 = (Array.isArray(dr) ? dr : [])[0]; if (d0 && y !== seasons[0]) DRAFTS[y] = { slot_to_roster: d0.slot_to_roster_id || Object.fromEntries(Object.entries(d0.draft_order || {}).map(([u, sl]) => [sl, (S[y].rosters.find((r) => r.owner_id === u) || {}).roster_id])), picks: dp[d0.draft_id] || [] }; }
const trades = [], order = (y, w) => seasons.indexOf(y) * 100 + w;
for (const y of seasons) for (const [w, list] of Object.entries(S[y].tx)) for (const t of list || []) { if (t.type !== 'trade' || t.status !== 'complete' || (t.roster_ids || []).length !== 2) continue; const wk = t.leg || Number(w), sides = {};
  for (const rid of t.roster_ids) sides[rid] = { players: [], picks: [], par: 0 };
  for (const [pid, rid] of Object.entries(t.adds || {})) { if (!sides[rid]) continue; let v = 0; for (const z of seasons) for (const x of starts[z]) if (x.pid === pid && x.rid === rid && order(z, x.w) >= order(y, wk)) v += par(x, z); sides[rid].players.push({ n: nameOf(pid), pos: posOf(pid), par: r1(v) }); sides[rid].par += v; }
  // a traded pick is followed to the rookie it became: counted for this side only if this side made the selection and then started the player
  for (const p of t.draft_picks || []) { const sd = sides[p.owner_id]; if (!sd) continue; const dr = DRAFTS[String(p.season)], slot = dr && Object.entries(dr.slot_to_roster || {}).find(([, r]) => r === p.roster_id), pk = slot && dr.picks.find((k) => k.round === p.round && k.draft_slot === +slot[0]);
    if (!pk) { sd.picks.push({ label: `${p.season} round ${p.round}`, status: dr ? 'not found in that draft' : 'not yet used' }); continue; }
    if (pk.roster_id !== p.owner_id) { sd.picks.push({ label: `${p.season} round ${p.round}`, status: 'traded on before the draft' }); continue; }
    let v = 0; for (const z of seasons) for (const x of starts[z]) if (x.pid === pk.player_id && x.rid === p.owner_id) v += par(x, z); sd.picks.push({ label: `${p.season} round ${p.round}`, n: nameOf(pk.player_id), pos: posOf(pk.player_id), par: r1(v) }); sd.par += v; }
  const [a, b] = t.roster_ids; trades.push({ id: t.transaction_id, y: Number(y), w: wk, at: t.status_updated || t.created, a, b, sa: { ...sides[a], par: r1(sides[a].par) }, sb: { ...sides[b], par: r1(sides[b].par) }, swing: r1(Math.abs(sides[a].par - sides[b].par)) }); }
const seenT = new Set(), tr = trades.filter((t) => !seenT.has(t.id) && seenT.add(t.id)).sort((x, z) => z.at - x.at);
const ledger = Object.fromEntries(ids.map((id) => [id, { n: 0, net: 0 }])), partners = {}; for (const t of tr) { for (const [me, mine, theirs, o] of [[t.a, t.sa, t.sb, t.b], [t.b, t.sb, t.sa, t.a]]) { if (!ledger[me]) continue; ledger[me].n++; ledger[me].net = r1(ledger[me].net + mine.par - theirs.par); } const k = [t.a, t.b].sort((x, z) => x - z).join('-'); partners[k] = (partners[k] || 0) + 1; }
const tradeCourt = { trades: tr, ledger, partners };
// ---- weekly scores (current season, regular season) for the score-pattern chart ----
const scores = Object.fromEntries(ids.map((id) => [id, reg.map((w) => ({ w, pts: r2(score[w][id] || 0), won: opp[w][id] != null && score[w][id] > score[w][opp[w][id]] }))]));

await writeFile('site/data/lab.json', JSON.stringify({ generated_at: C.generated_at, season: C.season, through_week: C.through_week, backtest, elo, multiverse, luck, bench, ballot, positions: dna, talent, draft, waivers, trade_court: tradeCourt, scores, replacement: repl[cur] }));
console.log(`lab.json: backtest ${backtest.games} games (favourite won ${backtest.favourite_won}, Brier ${backtest.brier}); elo ${elo.points.length} weeks; bench seasons ${Object.keys(bench.eff).length}; ballot fields ${fields.length}`);
