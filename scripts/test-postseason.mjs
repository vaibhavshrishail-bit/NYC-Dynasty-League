// Checks the postseason file against the Commissioner's Playbook rules, whatever stage the season is at.
import fs from 'node:fs';
const P = JSON.parse(fs.readFileSync('site/data/postseason.json', 'utf8')); let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const s = (k) => P.seeds[k - 1], g = Object.fromEntries(P.games.map((x) => [x.id, x])), pair = (x, a, b) => x && ((x.a === a && x.b === b) || (x.a === b && x.b === a));
ok(P.seeds.length === 12 && new Set(P.seeds).size === 12, 'twelve seeds');
ok(['regular', 'playoffs', 'complete'].includes(P.phase), 'phase');
ok(pair(g.C1, s(3), s(6)), 'C1 is 3 v 6'); ok(pair(g.C2, s(4), s(5)), 'C2 is 4 v 5');
ok(pair(g.T1, s(8), s(9)), 'T1 is 8 v 9'); ok(pair(g.T2, s(7), s(10)), 'T2 is 7 v 10');
ok(P.byes[0] === s(1) && P.byes[1] === s(2), 'byes are seeds 1 and 2'); ok(P.toilet_byes[0] === s(11) && P.toilet_byes[1] === s(12), 'seeds 11 and 12 sit out');
for (const x of P.games) { ok(x.week === P.weeks[x.round - 1], x.id + ' week'); if (x.status === 'final') { ok(x.won != null && x.lost != null && x.won !== x.lost, x.id + ' has a winner'); ok(x.tie || (x.pa > x.pb ? x.won === x.a : x.won === x.b), x.id + ' winner scored more'); } }
if (g.C1.status === 'final' && g.C2.status === 'final') { const al = [g.C1.won, g.C2.won].sort((a, b) => P.status[a].seed - P.status[b].seed);
  ok(pair(g.C3, s(1), al[1]), 'seed 1 plays the lowest seed left'); ok(pair(g.C4, s(2), al[0]), 'seed 2 plays the other'); ok(pair(g.C5, g.C1.lost, g.C2.lost), 'fifth place'); }
if (g.T1.status === 'final' && g.T2.status === 'final') { ok(pair(g.T3, s(12), g.T1.lost), 'T3'); ok(pair(g.T4, s(11), g.T2.lost), 'T4'); }
if (g.C3.status === 'final' && g.C4.status === 'final') { ok(pair(g.C6, g.C3.won, g.C4.won), 'final'); ok(pair(g.C7, g.C3.lost, g.C4.lost), 'third place'); }
if (g.T3.status === 'final' && g.T4.status === 'final') ok(pair(g.T5, g.T3.lost, g.T4.lost), 'Toilet Bowl is the two losers');
if (P.phase === 'complete') { ok(P.champion === g.C6.won && P.runner_up === g.C6.lost, 'champion'); ok(P.toilet_loser === g.T5.lost, 'last place'); }
else ok(P.champion == null, 'no champion before the final');
for (const r of P.seeds) ok(P.status[r] && typeof P.status[r].line === 'string', 'status ' + r);
// the week-by-week record follows the Playbook's pairings, not Sleeper's fixed bracket (scripts/apply-playbook-pairings.mjs)
{ const C = JSON.parse(fs.readFileSync('site/data/canonical.json', 'utf8')), R = Object.fromEntries(C.franchises.map((f) => [f.roster_id, f.results || []]));
  for (const x of P.games) if (x.status === 'final' && x.week <= C.through_week) { const ra = R[x.a].find((r) => r.week === x.week), rb = R[x.b].find((r) => r.week === x.week); ok(ra && ra.opp === x.b && rb && rb.opp === x.a, x.id + ': the week-by-week results record this pairing'); }
  for (const f of C.franchises) for (const r of f.results || []) if (P.weeks.includes(r.week) && r.opp != null && P.games.some((x) => x.week === r.week && x.a != null && x.b != null)) ok(P.games.some((x) => x.week === r.week && pair(x, f.roster_id, r.opp)), `week ${r.week}: franchise ${f.roster_id} has a result against ${r.opp}, which is not a Playbook game`); }
console.log(`${n} checks, ${bad} failed (${P.phase})`); process.exit(bad ? 1 : 0);
