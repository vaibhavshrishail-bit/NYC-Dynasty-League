#!/usr/bin/env python3
"""Which playoff games need a hype film. Usage: hype_targets.py now.json site/hype  ->  prints 'targets=[...]' for the workflow.
now.json is the output of `build_hype.py list`. A game is a target when both franchises are known, it is not final, and the film
on file (site/hype/<season>-<game>.json) was made for a different pairing or by an older version of the film. ONLY names games to render regardless."""
import json, os, sys, glob
now = json.load(open(sys.argv[1])); have = {}
for p in glob.glob(os.path.join(sys.argv[2], '*.json')):
    if os.path.basename(p) == 'hype.json': continue
    try: d = json.load(open(p)); have[d['game']] = d.get('key')
    except Exception: pass
only = [x.strip() for x in os.environ.get('ONLY', '').split(',') if x.strip()]
t = [g for g in now if g in only] if only else [g for g, v in now.items() if v['status'] != 'final' and have.get(g) != v['key']]
print('hype films to render:', ', '.join(t) or 'none', file=sys.stderr); print('targets=' + json.dumps(t))
