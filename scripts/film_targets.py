#!/usr/bin/env python3
"""Which films need rendering. Usage: film_targets.py now.json was.json  ->  prints 'targets=[...]' for the workflow.
now.json: the output of `build_cinematics.py fingerprint` (one hash per franchise and one for the documentary).
was.json: site/cinematics/editions.json from the films branch (what the published films were made from).
A film is a target when its hash differs from the published one, or it has never been rendered. ONLY limits the list to the
names given and renders them regardless; FORCE=yes renders everything."""
import json, os, sys
now = json.load(open(sys.argv[1])); was = json.load(open(sys.argv[2])); cfg = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'src/config/films.json')))
allowed = list(cfg.get('second_edition', [])) + (['documentary'] if cfg.get('documentary_second_edition') else [])
have = {k: (v or {}).get('inputs') for k, v in (was.get('films') or {}).items()}; have['documentary'] = (was.get('documentary') or {}).get('inputs')
only = [x.strip() for x in os.environ.get('ONLY', '').split(',') if x.strip()]; force = os.environ.get('FORCE', '').strip().lower() == 'yes'
if only: t = [x for x in allowed if x in only]
elif force: t = allowed
else: t = [x for x in allowed if now.get(x) and now.get(x) != have.get(x)]
print('films to render:', ', '.join(t) or 'none; every film is current', file=sys.stderr)
print('targets=' + json.dumps(t))
