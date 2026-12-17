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
else {
  // Some finished weeks differ between the endpoint and the ledger. Sleeper applies a stat correction to its standings week by week, and
  // not always when the endpoint shows it, so the right answer can be the endpoint for one week and the ledger for another (December 17,
  // 2026: the standings took the Week 14 corrections but still held the old Week 11 score). Try every mix of the differing weeks and
  // take the one that adds up to the standings, preferring the endpoint's copy wherever both work.
  const differs = (w) => { const L = ledger.weeks[w]; if (!L) return []; return L.filter((a) => { const b = (matchups[w] || []).find((x) => x.roster_id === a.roster_id); return !b || Math.abs((b.points || 0) - (a.points || 0)) > 0.005; }); };
  const dw = done.filter((w) => differs(w).length); let best = null;
  if (dw.length <= 12) for (let mask = 1; mask < (1 << dw.length); mask++) { const fx = { ...matchups }; let n = 0; dw.forEach((w, i) => { if (mask & (1 << i)) { fx[w] = ledger.weeks[w]; n++; } }); if (!disagreements(fx).length && (!best || n < best.n)) best = { fx, n, mask }; }
  if (!best) { const all = { ...matchups }; for (const w of dw) all[w] = ledger.weeks[w];
    // Once the regular season is over, every finished week has a saved copy that agreed with the standings at the time. A late stat correction
    // that the standings take only in part must not stop the site for the rest of the playoffs: keep the saved record and carry on (Dec 17, 2026).
    if (liveWeek >= pws && done.length && done.every((w) => ledger.weeks[w])) { const keep = { ...matchups }; for (const w of done) keep[w] = ledger.weeks[w]; await writeFile(`${S}/matchups.json`, JSON.stringify(keep));
      console.log("::warning::official scores: Sleeper's endpoint and standings disagree on a finished regular-season week in a way no mix explains. The regular season is over, so the saved record of every finished week is used and the site carries on.\n  fetched: " + fresh.join('\n  fetched: ')); process.exit(0); }
    console.error("official scores: no mix of the fetched scores and the saved ledger agrees with Sleeper's standings. Nothing will be published.\n  fetched: " + fresh.join('\n  fetched: ') + '\n  ledger:  ' + disagreements(all).join('\n  ledger:  ')); process.exit(1); }
  const fixed = best.fx, kept = [], taken = [];
  dw.forEach((w, i) => { const d = differs(w).map((a) => `roster ${a.roster_id} ${a.points} (endpoint ${((matchups[w] || []).find((x) => x.roster_id === a.roster_id) || {}).points})`).join(', '); if (best.mask & (1 << i)) kept.push(`week ${w}: ${d}`); else taken.push(`week ${w}: ${d}`); });
  await writeFile(`${S}/matchups.json`, JSON.stringify(fixed));
  // The agreeing set is the official one: save newly finished weeks, and weeks where the standings have now taken the endpoint's correction.
  let saved = 0; for (const w of done) if (JSON.stringify(ledger.weeks[w]) !== JSON.stringify(fixed[w])) { ledger.weeks[w] = fixed[w]; saved++; }
  if (saved) { await mkdir('site/data/official', { recursive: true }); await writeFile(LP, JSON.stringify(ledger)); }
  console.log("official scores: the endpoint and Sleeper's standings disagree on a finished week. Using the scores that add up to the standings." + (kept.length ? '\n  kept from the ledger (standings have not changed):\n    ' + kept.join('\n    ') : '') + (taken.length ? '\n  taken from the endpoint (standings now include the correction):\n    ' + taken.join('\n    ') : '') + (saved ? `\n  ${saved} week${saved > 1 ? 's' : ''} saved or updated in the ledger` : '')); }
