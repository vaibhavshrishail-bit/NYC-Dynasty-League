// Makes the playoff weeks' pairings in the fetched Sleeper data follow the Commissioner's Playbook.
//
// Why: Sleeper's bracket is fixed when the playoffs start; the Playbook re-seeds every round. From the second playoff week on the two can
// pair different franchises. Everything that records a finished week (each franchise's week-by-week results, head-to-head history, the
// week's closest game and upset) reads the pairings from Sleeper's matchup ids, so without this step those pages could record games that
// were never played under the league's rules. Scores are not touched: only who is paired with whom, for the current season's playoff weeks.
//
// Runs after a first build-canonical + build-postseason (which work out the Playbook's pairings from seeds and scores alone), and before
// the real builds. A week whose pairings are not known yet is left as Sleeper has it.
import { readFile, writeFile } from 'node:fs/promises';
const J = async (p) => JSON.parse(await readFile(p, 'utf8'));
const PS = await J('site/data/postseason.json').catch(() => null);
if (!PS || PS.phase === 'regular') { console.log('playbook pairings: regular season, nothing to do'); process.exit(0); }
const P = `site/data/sleeper/seasons/${PS.season}/matchups.json`, M = await J(P); let changed = 0; const notes = [];
for (const w of PS.weeks) { const rows = M[w]; if (!rows) continue; const gs = PS.games.filter((g) => g.week === w && g.a != null && g.b != null); if (!gs.length) continue;
  const want = {}; gs.forEach((g, i) => { want[g.a] = i + 1; want[g.b] = i + 1; });
  const was = {}; for (const r of rows) if (r.matchup_id != null) (was[r.matchup_id] = was[r.matchup_id] || []).push(r.roster_id);
  const same = (g) => Object.values(was).some((p) => p.length === 2 && p.includes(g.a) && p.includes(g.b)); const moved = gs.filter((g) => !same(g)).length + Object.values(was).filter((p) => !gs.some((g) => p.includes(g.a) && p.includes(g.b))).length;
  for (const r of rows) { const id = want[r.roster_id] ?? null; if (r.matchup_id !== id) { r.matchup_id = id; changed++; } }
  if (moved) notes.push(`week ${w}: ${gs.map((g) => `${g.a}v${g.b}`).join(', ')}`); }
if (changed) await writeFile(P, JSON.stringify(M));
console.log(notes.length ? `playbook pairings: Sleeper's bracket differed from the Playbook; pairings set to the Playbook's\n  ${notes.join('\n  ')}` : 'playbook pairings: Sleeper already pairs the playoff weeks as the Playbook does');
