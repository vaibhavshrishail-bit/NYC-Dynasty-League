#!/usr/bin/env python3
"""Playoff matchup hype films: one short film per postseason game whose two franchises are known.
Built only from the site's data files (postseason.json, weekly.json, league.json, canonical.json), on the documentary's engine.

  python3 scripts/build_hype.py list                 # which games can have a film, and the key each film is made from
  python3 scripts/build_hype.py plan C1              # print the shot list
  python3 scripts/build_hype.py stills C1 [t ...]    # test frames into build/stills
  python3 scripts/build_hype.py render C1 [C2 ...]   # site/hype/<season>-<game>.mp4 (+ .jpg, .json)

A film says who is playing, how they compare, who starts, what the result decides and the forecast. It recommends nothing.
"""
import sys, os, json, base64, asyncio, subprocess, importlib.util, hashlib, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); E = ROOT + '/src/engine'; B = ROOT + '/build/hype'; OUT = ROOT + '/site/hype'
BPM = 140; BEAT = 60.0 / BPM; BAR = BEAT * 4
J = lambda p: json.load(open(p)); up = lambda s: str(s).strip().upper()
c = J(ROOT + '/site/data/canonical.json'); L = J(ROOT + '/site/data/league.json'); WK = J(ROOT + '/site/data/weekly.json'); PS = J(ROOT + '/site/data/postseason.json')
SP = J(ROOT + '/site/data/sleeper/players.json'); F = {f['roster_id']: f for f in c['franchises']}; RANKS = c.get('player_ranks', {})
W1, W2, W3 = PS['weeks']
NEXT = {'C1': (f'SEMIFINAL IN WEEK {W2}', f'FIFTH-PLACE GAME'), 'C3': (f'THE TITLE GAME IN WEEK {W3}', 'THIRD-PLACE GAME'), 'C5': ('FIFTH PLACE', 'SIXTH PLACE'), 'C6': (f"{c['season']} CHAMPION", 'RUNNER-UP'), 'C7': ('THIRD PLACE', 'FOURTH PLACE'),
        'T1': ('SAFE. OUT OF THE TOILET BOWL', f'SINK TO A WEEK {W2} SEMIFINAL'), 'T3': ('SAFE. OUT OF THE TOILET BOWL', f'THE LAST GAME, WEEK {W3}'), 'T5': ('ESCAPE LAST PLACE', f"LAST PLACE, {c['season']}")}
NEXT['C2'] = NEXT['C1']; NEXT['C4'] = NEXT['C3']; NEXT['T2'] = NEXT['T1']; NEXT['T4'] = NEXT['T3']


def games(): return [g for g in PS['games'] if g['a'] is not None and g['b'] is not None]
def key(g): return hashlib.sha1(json.dumps([c['season'], g['id'], g['a'], g['b'], open(E + '/hype.js').read(), open(__file__).read()]).encode()).hexdigest()[:16]   # one film per pairing; a change to the film itself re-makes it


def plan(g):
    a, b = F[g['a']], F[g['b']]; ta, tb = L['teams'][str(g['a'])], L['teams'][str(g['b'])]; realm = 'pit' if g['bracket'] == 'toilet' else 'sum'
    pv = next((x for x in (WK.get('preview') or {}).get('games', []) if WK['preview'].get('week') == g['week'] and {x['a'], x['b']} == {g['a'], g['b']}), None)
    side = lambda f, sd: {'theme': f['theme'], 'name': up(f['manager']), 'team': up(f['team_name']), 'seed': sd, 'rec': f['record'].replace('–', '-')}
    A, Bb = side(a, g['seed_a']), side(b, g['seed_b'])
    wk = lambda rid: [x for w in sorted(L['weeks'], key=int) for gm in L['weeks'][w]['games'] for x in ([gm['pa']] if gm['a'] == rid else [gm['pb']] if gm['b'] == rid else [])]
    sa, sb = wk(g['a']), wk(g['b']); num = lambda x: f'{x:.1f}'
    def row(k, va, vb, fmt=num, hi=True): return {'k': k, 'a': fmt(va), 'b': fmt(vb), 'w': '' if va == vb else ('a' if (va > vb) == hi else 'b')}
    wins = lambda f: int(f['record'].replace('–', '-').split('-')[0])
    rows = [{'k': 'RECORD', 'a': A['rec'], 'b': Bb['rec'], 'w': '' if wins(a) == wins(b) else 'a' if wins(a) > wins(b) else 'b'}, row('POINTS A WEEK', sum(sa) / len(sa), sum(sb) / len(sb)), row('BEST WEEK', max(sa), max(sb)), row('LAST THREE WEEKS', sum(sa[-3:]) / 3, sum(sb[-3:]) / 3)]
    ser = (pv or {}).get('series')
    if ser and ser.get('games'): x, y = (ser['a'], ser['b']) if pv['a'] == g['a'] else (ser['b'], ser['a']); rows.append({'k': 'ALL-TIME SERIES', 'a': str(x), 'b': str(y), 'w': '' if x == y else 'a' if x > y else 'b'})
    if pv and pv.get('projected'): pa_, pb_ = pv['projected'] if pv['a'] == g['a'] else pv['projected'][::-1]; rows.append(row('PROJECTED THIS WEEK', pa_, pb_))
    def stars(rid):
        lu = (pv or {}).get('lineup_a' if pv and pv['a'] == rid else 'lineup_b') if pv else None
        if lu: top = sorted([p for p in lu if not p.get('empty') and p.get('projected') is not None], key=lambda p: -p['projected'])[:3]; out = [(p['player_id'], p['name'], p.get('nfl_team'), p['projected'], 'PROJECTED') for p in top]
        else: top = [p for p in L['teams'][str(rid)]['roster'] if p.get('starter')][:3]; out = [(p.get('player_id'), p['name'], p.get('nfl_team'), None, '') for p in top]
        res = []
        for pid, name, tm, pts, k in out:
            p = SP.get(str(pid)) or {}; res.append({'l': up(p.get('last_name') or name.split(' ')[-1]), 'num': '' if p.get('number') is None else str(p['number']), 'tm': tm or p.get('team') or 'FA', 'name': up(name), 'rank': RANKS.get(str(pid), ''), 'pos': p.get('position', ''), 'pts': pts, 'k': k})
        return res
    win = (pv['win'] if pv['a'] == g['a'] else pv['win'][::-1])[0] if pv and pv.get('win') else None
    eyebrow = f"THE {'TRENCHES' if realm == 'pit' else 'SUMMIT'}   ·   WEEK {g['week']}   ·   {c['season']} PLAYOFFS"; label = up(g['label'].replace('Toilet Bowl, ', 'TOILET BOWL ').replace('The Toilet Bowl', 'THE TOILET BOWL'))
    nx = NEXT[g['id']]; line = f"WIN: {nx[0]}.   LOSE: {nx[1]}."
    shots = []; bars = 0
    def add(nb, **k): nonlocal bars; shots.append(dict(t0=round(bars * BAR, 4), dur=round(nb * BAR, 4), bars=nb, realm=realm, **k)); bars += nb
    add(4, type='h_open', theme='city', dim=.62, eyebrow=eyebrow, label=label, a=A, b=Bb, line=line)
    add(max(4, 1 + (len(rows) * 3 + 3) // 4 + 1), type='h_tape', theme=a['theme'], dim=.74, a=A, b=Bb, rows=rows)
    for f_, sd, rid in ((a, A, g['a']), (b, Bb, g['b'])):
        st = stars(rid)
        if st: add(3, type='h_stars', theme=f_['theme'], dim=.6, side=sd, head=sd['name'] + "'S STARTERS", sub=('TOP THREE BY PROJECTION' if st[0]['k'] else 'IN THE LINEUP') + f"   ·   SEED {sd['seed']}", players=st)
    add(3, type='h_stakes', theme=b['theme'], dim=.72, win=nx[0], lose=nx[1])
    add(4, type='h_close', theme='city', dim=.66, a=A, b=Bb, pa=win, basis='LINEUP FORECAST' if win is not None else '', big='WHO YOU GOT?', sub='VOTE ON THE PLAYOFFS PAGE', foot=f"{A['name']} V {Bb['name']}   ·   WEEK {g['week']}")
    dur = round(bars * BAR, 4); kinds = {'h_open': 'intro', 'h_tape': 'full', 'h_stars': 'full', 'h_stakes': 'break', 'h_close': 'outro'}; sect = []; bcount = 0
    for s in shots:
        k = kinds[s['type']]
        if sect and sect[-1][2] == k: sect[-1] = (sect[-1][0], sect[-1][1] + s['bars'], k)
        else: sect.append((bcount, s['bars'], k))
        bcount += s['bars']
    lg = E + '/league-logo.png'
    return {'logo': ('data:image/png;base64,' + base64.b64encode(open(lg, 'rb').read()).decode()) if os.path.exists(lg) else '', 'dur': dur, 'beat': BEAT, 'bar': BAR, 'weeks': 0, 'season': c['season'], 'through_week': c['through_week'],
            'titles': {f['theme']: len(f['titles']) for f in c['franchises']}, 'shots': shots, 'sections': sect, 'hits': [s['t0'] for s in shots[1:]] + [BEAT * 2, BEAT * 12]}


def html(doc, gid, audio=None):
    s = open(E + '/shell.html').read().replace('/*FONTS*/', open(E + '/fonts.css').read()).replace('/*CORE*/', open(E + '/core.js').read()).replace('/*THEMES*/', open(E + '/themes.js').read() + '\nconst DOC2=' + json.dumps(doc) + ';\n' + open(E + '/doc2.js').read() + '\n' + open(E + '/hype.js').read())
    bd = J(ROOT + '/src/nfl-badges/badges.json') if os.path.exists(ROOT + '/src/nfl-badges/badges.json') else {}; pls = [p for sh in doc['shots'] if sh['type'] == 'h_stars' for p in sh['players']]
    cfg = {'theme': 'city', 'team': '', 'manager': '', 'sub': '', 'lines': [], 'players': pls or [{}], 'titles': doc['titles'], 'badges': {p['tm']: {k: bd[p['tm']][k] for k in ('emblem', 'font', 'p', 's', 'e', 't', 'ring')} for p in pls if p.get('tm') in bd}}
    s = s.replace('/*TITLE*/', 'Playoff hype ' + gid).replace('/*CFG*/', json.dumps(cfg)).replace('/*AUDIO*/', 'data:audio/mp4;base64,' + base64.b64encode(open(audio, 'rb').read()).decode() if audio else '')
    os.makedirs(B, exist_ok=True); open(f'{B}/{gid}.html', 'w').write(s)


async def frames(doc, gid, times=None, fps=30):
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}), args=['--no-sandbox']); pg = await b.new_page(viewport={'width': 1300, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file://' + f'{B}/{gid}.html'); await pg.evaluate('window.__ready'); await pg.evaluate("LOGO.src ? LOGO.decode().catch(() => 0) : 0")
        if times:
            os.makedirs(ROOT + '/build/stills', exist_ok=True)
            for tm in times: d = await pg.evaluate(f'window.__frame({tm},0.8)'); open(f"{ROOT}/build/stills/hype_{gid}_{tm:06.2f}.jpg", 'wb').write(base64.b64decode(d.split(',')[1]))
        else:
            n = int(doc['dur'] * fps)
            ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', str(fps), '-c:v', 'mjpeg', '-i', '-', '-vf', 'scale=1280:-2', '-c:v', 'libx264', '-crf', '25', '-preset', 'medium', '-pix_fmt', 'yuv420p', f'{B}/{gid}.video.mp4'], stdin=subprocess.PIPE)   # 720p: these are watched on phones from a bracket sheet, and should start quickly
            for i in range(n): d = await pg.evaluate(f'window.__frame({i / fps},0.9)'); ff.stdin.write(base64.b64decode(d.split(',')[1]))
            ff.stdin.close(); assert ff.wait() == 0
            d = await pg.evaluate(f'window.__frame({BAR * 3.6},0.9)'); open(f'{B}/{gid}.poster.jpg', 'wb').write(base64.b64decode(d.split(',')[1]))
        await b.close()
        if errs: print('page errors', errs[:3])
        return not errs


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'list'; G = {g['id']: g for g in games()}; want = [x for x in sys.argv[2:] if x in G]
    if cmd == 'list': print(json.dumps({g['id']: {'key': key(g), 'a': g['a'], 'b': g['b'], 'week': g['week'], 'status': g['status']} for g in G.values()}))
    elif cmd == 'plan':
        for gid in want:
            d = plan(G[gid]); print(gid, d['dur'], 's', d['sections'])
            for s in d['shots']: print(f"  [{s['t0']:6.2f}s +{s['dur']:5.2f}s] {s['type']:9} {s['theme']:12} " + json.dumps({k: v for k, v in s.items() if k not in ('t0', 'dur', 'bars', 'type', 'theme', 'dim', 'realm')})[:420])
    elif cmd == 'stills':
        gid = sys.argv[2]; d = plan(G[gid]); html(d, gid); ts = [float(x) for x in sys.argv[3:]] or [s['t0'] + s['dur'] * .85 for s in d['shots']]; assert asyncio.run(frames(d, gid, times=ts)); print('stills at', ts)
    elif cmd == 'render':
        spec = importlib.util.spec_from_file_location('s2', E + '/score2.py'); a = importlib.util.module_from_spec(spec); spec.loader.exec_module(a); os.makedirs(B, exist_ok=True); os.makedirs(OUT, exist_ok=True)
        for gid in want:
            g = G[gid]; d = plan(g); name = f"{c['season']}-{gid}"
            a.score2(f'{B}/{gid}.wav', d['dur'], BPM, d['sections'], d['hits'], seed=40 + sum(map(ord, gid)) + g['a'] * 3 + g['b'], root=36.71 if g['bracket'] == 'toilet' else 43.65)
            subprocess.check_call(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{B}/{gid}.wav', '-c:a', 'aac', '-b:a', '160k', f'{B}/{gid}.m4a']); html(d, gid, f'{B}/{gid}.m4a'); assert asyncio.run(frames(d, gid))
            subprocess.check_call(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{B}/{gid}.video.mp4', '-i', f'{B}/{gid}.m4a', '-c:v', 'copy', '-c:a', 'copy', '-shortest', '-movflags', '+faststart', f'{OUT}/{name}.mp4'])
            subprocess.check_call(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{B}/{gid}.poster.jpg', '-vf', 'scale=960:-2', '-q:v', '4', f'{OUT}/{name}.jpg'])
            json.dump({'game': gid, 'season': c['season'], 'week': g['week'], 'a': g['a'], 'b': g['b'], 'key': key(g), 'duration': d['dur'], 'file': f'{name}.mp4', 'poster': f'{name}.jpg', 'rendered_at': datetime.datetime.utcnow().isoformat() + 'Z'}, open(f'{OUT}/{name}.json', 'w'))
            print('rendered', name, os.path.getsize(f'{OUT}/{name}.mp4') // 1024, 'KB', flush=True)
