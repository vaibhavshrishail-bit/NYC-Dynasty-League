// Keeps completed weeks' scores in step with Sleeper's OFFICIAL standings. Runs right after fetch-sleeper.mjs, before any build.
//
// Why: Sleeper's matchup endpoint can change a finished week's points long after the week closed (a late stat correction), while
// Sleeper's own standings (each roster's wins, losses and points-for) do not change. On Nov 30, 2026 the endpoint moved a Week 11 score
// from 137.54 to 140.54, which would have flipped a 139.66-137.54 loss into a win; Sleeper's standings still recorded the loss.
// The standings are the league's record, so they decide.
//
// Rule, applied to regular-season weeks Sleeper's NFL week counter has moved past:
//   1. If the freshly fetched scores add up to Sleeper's standings for every roster, they are official: save them to the ledger
//      (site/data/official/scores-<season>.json) and use them.
//   2. If they do not, put back the ledger's copy of each completed week and check again. If that adds up, use it (and say so).
//   3. If neither adds up, stop with an error so nothing is published; the site stays on its last good version.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const J = async (p) => JSON.parse(await readFile(p, 'utf8'));
const D = 'site/data/sleeper', idx = await J(`${D}/index.json`), season = String(idx.nfl_state.season), S = `${D}/seasons/${season}`;
const [league, rosters, matchups] = await Promise.all([J(`${S}/league.json`), J(`${S}/rosters.json`), J(`${S}/matchups.json`)]);
const st = idx.nfl_state, liveWeek = String(st.season) === season && st.season_type === 'regular' ? st.week : st.season_type === 'post' ? 99 : 0;
const pws = league.settings.playoff_week_start, LP = `site/data/official/scores-${season}.json`;
const done = Object.keys(matchups).map(Number).filter((w) => w < liveWeek && w < pws && (matchups[w] || []).some((m) => (m.points || 0) > 0)).sort((a, b) => a - b);
const ledger = await J(LP).catch(() => ({ season: Number(season), _note: "Scores for completed weeks as they stood when they agreed with Sleeper's official standings. Maintained by scripts/official-scores.mjs.", weeks: {} }));
function disagreements(M) { const out = [];
  for (const r of rosters) { let w = 0, l = 0, t = 0, pf = 0;
    for (const wk of done) { const ms = M[wk] || [], me = ms.find((m) => m.roster_id === r.roster_id); if (!me || !me.matchup_id) continue; const opp = ms.find((m) => m.matchup_id === me.matchup_id && m.roster_id !== r.roster_id); if (!opp) continue;
      pf += me.points || 0; if (me.points > opp.points) w++; else if (me.points < opp.points) l++; else t++; }
    const s = r.settings, spf = (s.fpts || 0) + (s.fpts_decimal || 0) / 100;
    if (s.wins !== w || s.losses !== l || (s.ties || 0) !== t || Math.abs(spf - pf) > 0.06) out.push(`roster ${r.roster_id}: scores give ${w}-${l}${t ? '-' + t : ''}, ${pf.toFixed(2)} pts; Sleeper standings say ${s.wins}-${s.losses}${s.ties ? '-' + s.ties : ''}, ${spf.toFixed(2)} pts`); }
  return out; }
const fresh = disagreements(matchups);
if (!fresh.length) { let n = 0; for (const w of done) { if (JSON.stringify(ledger.weeks[w]) !== JSON.stringify(matchups[w])) n++; ledger.weeks[w] = matchups[w]; }
  await mkdir('site/data/official', { recursive: true }); await writeFile(LP, JSON.stringify(ledger));
  console.log(`official scores: fetched scores agree with Sleeper's standings through week ${done[done.length - 1] ?? 0}${n ? ` (${n} week${n > 1 ? 's' : ''} saved or updated in the ledger)` : ''}`); }
else { const fixed = { ...matchups }, changed = [];
  for (const w of done) { const L = ledger.weeks[w]; if (!L) continue; const diff = L.filter((a) => { const b = (matchups[w] || []).find((x) => x.roster_id === a.roster_id); return !b || Math.abs((b.points || 0) - (a.points || 0)) > 0.005; });
    if (diff.length) { fixed[w] = L; changed.push(`week ${w}: ${diff.map((a) => `roster ${a.roster_id} ${a.points} (endpoint now says ${((matchups[w] || []).find((x) => x.roster_id === a.roster_id) || {}).points})`).join(', ')}`); } }
  const after = disagreements(fixed);
  if (after.length) { console.error("official scores: neither the fetched scores nor the saved ledger agree with Sleeper's standings. Nothing will be published.\n  fetched: " + fresh.join('\n  fetched: ') + '\n  ledger:  ' + after.join('\n  ledger:  ')); process.exit(1); }
  await writeFile(`${S}/matchups.json`, JSON.stringify(fixed));
  // Weeks finished since the endpoint last agreed are not in the ledger yet. This set agrees with the standings, so save them now:
  // otherwise a later change by the endpoint to one of those weeks would leave no good copy (this froze the site on December 17, 2026).
  let added = 0; for (const w of done) if (!ledger.weeks[w]) { ledger.weeks[w] = fixed[w]; added++; }
  if (added) { await mkdir('site/data/official', { recursive: true }); await writeFile(LP, JSON.stringify(ledger)); console.log(`official scores: ${added} newly finished week${added > 1 ? 's' : ''} saved to the ledger`); }
  console.log("official scores: Sleeper's matchup endpoint has changed a finished week, but Sleeper's standings have not. Using the scores that match the standings.\n  " + changed.join('\n  ')); }
