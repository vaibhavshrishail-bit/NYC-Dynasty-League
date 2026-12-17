// The postseason, by the Playbook: site/data/postseason.json. Runs after build-canonical and before build-weekly.
//  - Seeds: 1-5 by regular-season record (points for breaks ties), 6 is the top scorer left, 7-12 by record then points. Taken from canonical.standings,
//    which uses that rule; once the regular season is over they are final.
//  - Championship: 3 v 6 and 4 v 5 in the first playoff week while 1 and 2 sit out. The field is RE-SEEDED each round: in the semifinals seed 1 plays the
//    lowest seed left and seed 2 plays the other. Final and third-place game in the last week; the Wild Card losers play for fifth.
//  - Toilet Bowl (format confirmed by the commissioner, December 2026): 8 v 9 and 7 v 10 while 11 and 12 sit out; the LOSER moves on. Seed 12 then meets the
//    8-9 loser and seed 11 the 7-10 loser; those two losers play the Toilet Bowl and its loser finishes last.
// Scores are each roster's Sleeper points for the week, whoever Sleeper happened to pair it with. Sleeper's own bracket does not re-seed, so when its pairing
// differs from the Playbook's the game is flagged (sleeper_pairs_differently) rather than silently following Sleeper.
import { readFile, writeFile } from 'node:fs/promises';
const J = async (p) => JSON.parse(await readFile(p, 'utf8'));
const C = await J('site/data/canonical.json'), S = `site/data/sleeper/seasons/${C.season}`, mu = await J(`${S}/matchups.json`).catch(() => ({}));
const start = C.playoff_week_start, cur = C.current_week, through = C.through_week, seeds = C.standings, seedOf = Object.fromEntries(seeds.map((r, i) => [r, i + 1]));
const phase = cur < start && through < start - 1 ? 'regular' : through >= start + 2 || cur > start + 2 ? 'complete' : 'playoffs';
const pts = (w, r) => { const e = (mu[w] || []).find((m) => m.roster_id === r); return e && e.points != null ? e.points : null; };
const sleeperPair = (w, a, b) => { const ea = (mu[w] || []).find((m) => m.roster_id === a), eb = (mu[w] || []).find((m) => m.roster_id === b); if (!ea || !eb || (ea.matchup_id == null && eb.matchup_id == null)) return null; return ea.matchup_id != null && ea.matchup_id === eb.matchup_id; };
const games = [];
// a game between two roster ids (either may be null while undecided); "need" says who it is waiting for
function game(id, bracket, round, week, label, a, b, need) { const known = a != null && b != null, pa = known ? pts(week, a) : null, pb = known ? pts(week, b) : null, fin = known && week <= through, live = known && !fin && week === cur;
  // higher seed first; a tie on points goes to the higher seed (Sleeper breaks ties its own way; a tied playoff game needs the commissioner)
  if (known && seedOf[a] > seedOf[b]) return game(id, bracket, round, week, label, b, a, need);
  const hi = fin ? (pa === pb ? a : pa > pb ? a : b) : null, lo = fin ? (hi === a ? b : a) : null, sp = known && phase !== 'regular' && week <= cur ? sleeperPair(week, a, b) : null;
  const g = { id, bracket, round, week, label, a, b, seed_a: a != null ? seedOf[a] : null, seed_b: b != null ? seedOf[b] : null, need: need || null, pa: fin || live ? pa : null, pb: fin || live ? pb : null, status: fin ? 'final' : live ? 'live' : 'upcoming', won: hi, lost: lo, tie: fin && pa === pb, sleeper_pairs_differently: sp === false };
  games.push(g); return g; }
const s = (n) => seeds[n - 1];
// ---- championship ----
const q1 = game('C1', 'championship', 1, start, 'Playoff Wild Card', s(3), s(6)), q2 = game('C2', 'championship', 1, start, 'Playoff Wild Card', s(4), s(5));
const r1done = q1.won != null && q2.won != null, alive = r1done ? [s(1), s(2), q1.won, q2.won].sort((x, y) => seedOf[x] - seedOf[y]) : null;
const sf1 = alive ? game('C3', 'championship', 2, start + 1, 'Playoff Semifinal', alive[0], alive[3]) : game('C3', 'championship', 2, start + 1, 'Playoff Semifinal', s(1), null, 'the lowest seed left');
const sf2 = alive ? game('C4', 'championship', 2, start + 1, 'Playoff Semifinal', alive[1], alive[2]) : game('C4', 'championship', 2, start + 1, 'Playoff Semifinal', s(2), null, 'the other Wild Card winner');
const fifth = r1done ? game('C5', 'placement', 2, start + 1, '5th Place Game', q1.lost, q2.lost) : game('C5', 'placement', 2, start + 1, '5th Place Game', null, null, 'the two Wild Card losers');
const sfdone = sf1.won != null && sf2.won != null;
const fin = sfdone ? game('C6', 'championship', 3, start + 2, 'Championship', sf1.won, sf2.won) : game('C6', 'championship', 3, start + 2, 'Championship', null, null, 'the two semifinal winners');
const third = sfdone ? game('C7', 'placement', 3, start + 2, '3rd Place Game', sf1.lost, sf2.lost) : game('C7', 'placement', 3, start + 2, '3rd Place Game', null, null, 'the two semifinal losers');
// ---- Toilet Bowl: the loser moves on ----
const t1 = game('T1', 'toilet', 1, start, 'Toilet Bowl Rd. 1', s(8), s(9)), t2 = game('T2', 'toilet', 1, start, 'Toilet Bowl Rd. 1', s(7), s(10));
const t3 = t1.lost != null ? game('T3', 'toilet', 2, start + 1, 'Toilet Bowl Rd. 2', s(12), t1.lost) : game('T3', 'toilet', 2, start + 1, 'Toilet Bowl Rd. 2', s(12), null, `the loser of ${seedOf[s(8)]} v ${seedOf[s(9)]}`);
const t4 = t2.lost != null ? game('T4', 'toilet', 2, start + 1, 'Toilet Bowl Rd. 2', s(11), t2.lost) : game('T4', 'toilet', 2, start + 1, 'Toilet Bowl Rd. 2', s(11), null, `the loser of ${seedOf[s(7)]} v ${seedOf[s(10)]}`);
const tb = t3.lost != null && t4.lost != null ? game('T5', 'toilet', 3, start + 2, 'Toilet Bowl Final', t3.lost, t4.lost) : game('T5', 'toilet', 3, start + 2, 'Toilet Bowl Final', null, null, 'the two semifinal losers');
// ---- where each franchise stands ----
const status = {}; for (const r of seeds) { const sd = seedOf[r], mine = games.filter((g) => g.a === r || g.b === r), nowG = mine.find((g) => g.status !== 'final'), lastG = [...mine].reverse().find((g) => g.status === 'final');
  let st, line;
  if (phase === 'regular') { st = sd <= 2 ? 'bye' : sd <= 6 ? 'in' : sd >= 11 ? 'toilet_bye' : 'toilet'; line = sd <= 6 ? `Seed ${sd} as things stand` : `Outside the six as things stand`; }
  else if (fin.won === r) { st = 'champion'; line = 'Champion'; }
  else if (tb.lost === r) { st = 'last'; line = 'Lost the Toilet Bowl'; }
  else if (nowG && nowG.bracket === 'championship') { st = 'alive'; line = `${nowG.label}, Week ${nowG.week}`; }
  else if (nowG && nowG.bracket === 'toilet') { st = 'toilet'; line = `${nowG.label}, Week ${nowG.week}`; }
  else if (nowG) { st = 'placement'; line = `${nowG.label}, Week ${nowG.week}`; }
  else if (sd <= 2 && !mine.length) { st = 'bye'; line = `Wild Card bye; semifinal in Week ${start + 1}`; }
  else if (sd >= 11 && !mine.some((g) => g.status === 'final') && !mine.length) { st = 'toilet_bye'; line = `Sits out Week ${start}; Toilet Bowl Rd. 2 in Week ${start + 1}`; }
  else if (lastG && lastG.bracket === 'toilet' && lastG.won === r) { st = 'safe'; line = 'Out of the Toilet Bowl: safe'; }
  else if (lastG && lastG.id === 'C6') { st = 'runner_up'; line = 'Runner-up'; }
  else if (lastG) { st = 'done'; line = lastG.bracket === 'placement' ? `${lastG.won === r ? 'Won' : 'Lost'} the ${lastG.label.replace('Place', 'place').replace('Game', 'game')}` : 'Season over'; }
  else { st = sd <= 6 ? 'alive' : 'toilet'; line = ''; }
  status[r] = { seed: sd, state: st, line }; }
const differ = games.filter((g) => g.sleeper_pairs_differently);
const out = { generated_at: C.generated_at, season: C.season, phase, start_week: start, weeks: [start, start + 1, start + 2], current_week: cur, through_week: through, seeds, seeds_final: through >= start - 1, byes: [s(1), s(2)], toilet_byes: [s(11), s(12)], games, status,
  champion: fin.won, runner_up: fin.lost, third: third.won, toilet_loser: tb.lost,
  notes: differ.length ? [`Sleeper's bracket does not re-seed, so it pairs ${differ.length === 1 ? 'one game' : differ.length + ' games'} differently this postseason. The games shown here follow the Playbook; the scores are each team's own Sleeper points for the week.`] : [] };
await writeFile('site/data/postseason.json', JSON.stringify(out));
console.log(`postseason.json: ${phase}; ${games.filter((g) => g.status === 'final').length} final, ${games.filter((g) => g.status === 'live').length} live${differ.length ? `; ${differ.length} paired differently by Sleeper` : ''}${fin.won ? `; champion roster ${fin.won}` : ''}`);
