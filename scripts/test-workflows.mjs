// The deploy and film workflows run the same build scripts, so they must run the same Node version.
// (December 2026: the film workflow was on an older Node, a script used a newer feature, and every film render failed for a week.)
import fs from 'node:fs';
const v = (f) => [...fs.readFileSync(f, 'utf8').matchAll(/node-version:\s*'?(\d+)/g)].map((m) => m[1]);
const a = v('.github/workflows/refresh-and-deploy.yml'), b = v('.github/workflows/render-films.yml'), all = new Set([...a, ...b]);
if (!a.length || !b.length || all.size !== 1) { console.log('FAIL: Node versions differ between workflows', a, b); process.exit(1); }
console.log('workflows agree on Node ' + [...all][0]);
