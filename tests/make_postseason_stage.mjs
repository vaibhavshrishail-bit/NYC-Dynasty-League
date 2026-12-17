// Pretend later stages of the postseason, for tests only: takes the real postseason.json and decides games with made-up scores.
// Usage: node tests/make_postseason_stage.mjs <w16|w17|done> <postseason.json> <out.json>. Never written into site/data.
import fs from 'node:fs';
const stage = process.argv[2], src = process.argv[3], out = process.argv[4];
globalThis.window = {}; globalThis.esc = (s) => s; (0, eval)(fs.readFileSync('site/assets/bracket.js', 'utf8'));
const PS = JSON.parse(fs.readFileSync(src, 'utf8')), B = globalThis.window.Bracket;
const order = { w16: ['C1', 'C2', 'T1', 'T2'], w17: ['C1', 'C2', 'T1', 'T2', 'C3', 'C4', 'C5', 'T3', 'T4'], done: ['C1', 'C2', 'T1', 'T2', 'C3', 'C4', 'C5', 'T3', 'T4', 'C6', 'C7', 'T5'] }[stage];
let seedN = 7; const rnd = () => { seedN = (seedN * 9301 + 49297) % 233280; return seedN / 233280; };
for (const id of order) { const M = B.resolve(PS, {}, null), g = M.G[id], real = PS.games.find((x) => x.id === id); const upset = rnd() < 0.4, w = upset ? g.b : g.a, hi = 120 + rnd() * 50, lo = hi - (0.4 + rnd() * 25);
  Object.assign(real, { a: g.a, b: g.b, seed_a: PS.status[g.a].seed, seed_b: PS.status[g.b].seed, status: 'final', won: w, lost: w === g.a ? g.b : g.a, pa: +(w === g.a ? hi : lo).toFixed(2), pb: +(w === g.b ? hi : lo).toFixed(2) }); }
const M = B.resolve(PS, {}, null); for (const g of PS.games) { const r = M.G[g.id]; g.a = r.a; g.b = r.b; g.seed_a = r.seed_a; g.seed_b = r.seed_b; if (g.status !== 'final') g.status = 'upcoming'; }
PS.current_week = { w16: 16, w17: 17, done: 18 }[stage]; for (const g of PS.games) if (g.week === PS.current_week && g.status !== 'final') g.status = 'live';
if (stage === 'done') { PS.phase = 'complete'; PS.champion = M.champion; PS.runner_up = M.G.C6.lost; PS.third = M.G.C7.won; PS.toilet_loser = M.last; }
for (const [rid, s] of Object.entries(PS.status)) { const r = +rid, top = s.seed <= 6; if (stage === 'done') s.state = PS.champion === r ? 'champion' : PS.runner_up === r ? 'runner_up' : PS.toilet_loser === r ? 'last' : top ? 'done' : 'safe'; }
fs.writeFileSync(out, JSON.stringify(PS)); console.log(stage, 'champion', M.champion, 'last', M.last);
