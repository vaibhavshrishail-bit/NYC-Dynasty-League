// Records and points for the season in progress, taken from the completed weeks' matchups.
// Why: Sleeper's roster record can already include a result from the week still being played (seen on Monday Nov 30, 2026, before
// Monday night's game: one franchise showed 8 wins on Sleeper with only 7 in completed weeks). The site counts a week only once Sleeper's
// NFL week counter has moved past it, so wins, losses and points must come from the same completed weeks or the standings contradict
// the results beside them. In a normal week these numbers equal Sleeper's own; when they differ the completed-week numbers are used.
// Returns the roster ids that were adjusted. Playoff weeks are not part of the regular-season record and are left out by the caller.
export function settle(rosters, matchups, weeks) {
  const changed = [];
  for (const r of rosters) {
    let w = 0, l = 0, t = 0, pf = 0, pa = 0;
    for (const wk of weeks) { const ms = matchups[wk] || [], me = ms.find((m) => m.roster_id === r.roster_id); if (!me || !me.matchup_id) continue;
      const opp = ms.find((m) => m.matchup_id === me.matchup_id && m.roster_id !== r.roster_id); if (!opp) continue;
      pf += me.points || 0; pa += opp.points || 0; if (me.points > opp.points) w++; else if (me.points < opp.points) l++; else t++; }
    const cf = Math.round(pf * 100), ca = Math.round(pa * 100), s = r.settings;
    const same = s.wins === w && s.losses === l && (s.ties || 0) === t && Math.abs((s.fpts || 0) * 100 + (s.fpts_decimal || 0) - cf) <= 5;
    if (!same) changed.push(r.roster_id);
    Object.assign(s, { wins: w, losses: l, ties: t, fpts: Math.floor(cf / 100), fpts_decimal: cf % 100, fpts_against: Math.floor(ca / 100), fpts_against_decimal: ca % 100 });
  }
  return changed;
}
