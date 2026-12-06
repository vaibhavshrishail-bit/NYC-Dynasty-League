// NFL slate, joined to this league: which franchise holds each player in every NFL game, this week and the weeks ahead.
// Reads only what the refresh already saved (Sleeper rosters, lineups, schedule, projections). Describes; recommends nothing.
// Writes site/data/nfl.json:
//   players { id: { n, pos, t, rid, st, tx, ir, rk } }   every rostered player, with the franchise that holds him. st = in that franchise's current lineup
//   weeks { w: { games [{ away, home, date, kickoff, state }], byes [team], pairs [[a, b, label]], provisional, league } }
//   proj { id: points }  Sleeper's projection for the current week, scored with this league's settings.  points { id } = scored so far this week
import { readFile, writeFile } from 'node:fs/promises';
const J = async (p) => JSON.parse(await readFile(p, 'utf8'));
const D = 'site/data/sleeper', C = await J('site/data/canonical.json'), L = await J('site/data/league.json'), S = `${D}/seasons/${C.season}`;
const [matchups, players, lg, rosters, sched, KO, PS] = await Promise.all([J(`${S}/matchups.json`), J(`${D}/players.json`), J(`${S}/league.json`), J(`${S}/rosters.json`), J(`${D}/nfl_schedule.json`).catch(() => []), J(`${D}/nfl_kickoffs.json`).catch(() => ({})), J('site/data/postseason.json').catch(() => null)]);
const cur = C.current_week, regEnd = C.playoff_week_start - 1, r2 = (x) => Math.round(x * 100) / 100;
const prj = await J(`${D}/projections/${cur}.json`).catch(() => null), sc = lg.scoring_settings;
const proj = (pid) => { const s = prj?.[pid]?.stats; return s && Object.keys(s).length > 3 ? r2(Object.entries(s).reduce((a, [k, v]) => a + v * (sc[k] || 0), 0)) : null; };
const pos = (p) => { const f = (p?.fantasy_positions || [])[0] || p?.position || ''; return ['DE', 'DT', 'NT'].includes(f) ? 'DL' : ['CB', 'S', 'SS', 'FS'].includes(f) ? 'DB' : ['OLB', 'ILB', 'MLB'].includes(f) ? 'LB' : f; };
const out = { generated_at: C.generated_at, season: C.season, current_week: cur, available: sched.length > 100, players: {}, teams: {}, weeks: {}, proj: {}, points: {},
  note: 'Rosters and lineups are as they stand now. Projections are Sleeper\'s, scored with this league\'s settings, for the current week only.' };
for (const r of rosters) { const m = (matchups[cur] || matchups[String(cur)] || []).find((x) => x.roster_id === r.roster_id), st = new Set((m?.starters || r.starters || []).filter((p) => p !== '0')), tx = new Set(r.taxi || []), ir = new Set(r.reserve || []);
  for (const p of r.players || []) { const pl = players[p]; if (!pl) continue; const t = pl.team || null;
    out.players[p] = { n: [pl.first_name, pl.last_name].filter(Boolean).join(' ') || p, pos: pos(pl), t, rid: r.roster_id, st: st.has(p) ? 1 : 0, ...(tx.has(p) ? { tx: 1 } : {}), ...(ir.has(p) ? { ir: 1 } : {}), ...(C.player_ranks?.[p] ? { rk: C.player_ranks[p] } : {}) };
    if (t) (out.teams[t] ||= []).push(p); const pj = proj(p); if (pj != null && pj > 0) out.proj[p] = pj;
    const sp = m?.players_points?.[p]; if (sp != null && sp !== 0) out.points[p] = r2(sp); } }
const allTeams = [...new Set(sched.flatMap((g) => [g.home, g.away]))].sort(), stOf = { pre: 'pre', in: 'in', post: 'post', pre_game: 'pre', in_game: 'in', complete: 'post' };
for (let w = cur; w <= 18; w++) { const gs = sched.filter((g) => g.week === w); if (!gs.length) continue; const ko = KO[w] || KO[String(w)] || [];
  const games = gs.map((g) => { const k = ko.find((x) => x.home === g.home && x.away === g.away); return { away: g.away, home: g.home, date: g.date, kickoff: k?.kickoff || null, state: stOf[k?.state] || stOf[g.status] || 'pre' }; })
    .sort((a, b) => (a.kickoff || a.date + 'T23').localeCompare(b.kickoff || b.date + 'T23') || a.home.localeCompare(b.home));
  const playing = new Set(gs.flatMap((g) => [g.home, g.away])), byes = allTeams.filter((t) => !playing.has(t));
  let pairs = [], provisional = false, league = 'none';
  if (w <= regEnd) { league = 'regular'; pairs = (L.schedule[w] || L.schedule[String(w)] || (matchups[w] ? Object.values((matchups[w] || []).reduce((a, m) => { if (m.matchup_id) (a[m.matchup_id] ||= []).push(m.roster_id); return a; }, {})).filter((p) => p.length === 2) : [])).map(([a, b]) => [a, b, 'Week ' + w]); }
  else if (PS && PS.weeks.includes(w)) { league = 'playoffs'; provisional = PS.phase === 'regular'; pairs = PS.games.filter((g) => g.week === w && g.a != null && g.b != null).map((g) => [g.a, g.b, g.label]); }
  out.weeks[w] = { games, byes, pairs, provisional, league }; }
await writeFile('site/data/nfl.json', JSON.stringify(out));
console.log(`nfl.json: weeks ${Object.keys(out.weeks).join(',')}, ${Object.keys(out.players).length} rostered players, ${Object.keys(out.proj).length} projections`);
