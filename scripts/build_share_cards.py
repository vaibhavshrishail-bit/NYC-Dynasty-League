#!/usr/bin/env python3
"""The "Who you got?" share cards: one picture and one tiny page for every combination of picks on this week's playoff games.

A link preview (iMessage, WhatsApp, Slack) shows the picture named in the shared page's og:image, and a static site cannot draw a
picture per visitor. So every combination is drawn ahead of time: 3 choices a game (first franchise, second, no pick), 81 cards for
four games, 729 for six. Each is site/share/card.html photographed at 1200 by 630, so the card always matches the site's own numbers.

  python3 scripts/build_share_cards.py            # site/share/<season>-w<week>/<code>.jpg and .html, when the playoffs are on
  python3 scripts/build_share_cards.py a-b-0-a    # only these codes (for looking at one)
  python3 scripts/build_share_cards.py --index    # no pictures: only cards.json and each week's index.json (what the page reads to offer sharing)

Nothing is written outside the playoffs. This week and last week are kept (last week's cards show the results); older folders are removed.
"""
import sys, os, json, asyncio, itertools, shutil, subprocess, socket, time, html
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SITE = ROOT + '/site'; OUT = SITE + '/share'
def n_games(week): return sum(1 for g in PS.get('games', []) if g['week'] == week and g['a'] is not None and g['b'] is not None)


ABS = 'https://vaibhavshrishail-bit.github.io/NYC-Dynasty-League/'
PS = json.load(open(SITE + '/data/postseason.json')) if os.path.exists(SITE + '/data/postseason.json') else {'phase': 'regular'}


def page(season, week, code, n_picked, n, scale, final, high=630):
    img = f'{ABS}share/{season}-w{week}/{code}.jpg'; url = f'{ABS}share/{season}-w{week}/{code}.html'; dest = '../../playoffs.html'
    title = f'NYC Dynasty League playoffs, Week {week}: how my picks did' if final and n_picked else f'NYC Dynasty League playoffs, Week {week} results' if final else f'Who you got? NYC Dynasty League playoffs, Week {week}'
    desc = 'See the bracket and the pick\'em.' if final else ('My picks are in. ' if n_picked == n else f'{n_picked} of {n} picked. ' if n_picked else '') + 'Tap to cast your vote.'
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>{html.escape(title)}</title><meta name="description" content="{html.escape(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="NYC Dynasty League"><meta property="og:title" content="{html.escape(title)}"><meta property="og:description" content="{html.escape(desc)}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{img}"><meta property="og:image:width" content="{int(1200 * scale)}"><meta property="og:image:height" content="{int(high * scale)}"><meta property="og:image:alt" content="A card of this week's playoff games with projected scores, win chances and the sender's picks marked.">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="{img}">
<meta http-equiv="refresh" content="0; url={dest}"><link rel="canonical" href="{ABS}playoffs.html">
<style>body{{margin:0;background:#0a1222;color:#f2f4f8;font:18px/1.4 system-ui,sans-serif;text-align:center}}img{{max-width:100%;height:auto;display:block;margin:0 auto}}a{{color:#ffd24a}}p{{padding:16px}}</style></head>
<body><a href="{dest}"><img src="{code}.jpg" width="1200" height="{high}" alt="Who you got? This week's playoff games with the sender's picks marked."></a><p><a href="{dest}">Open the playoff bracket and vote</a></p>
<script>location.replace({json.dumps(dest)})</script></body></html>'''


async def main(only, index_only=False):
    if PS.get('phase') not in ('playoffs', 'complete'): json.dump({'season': 0, 'weeks': {}}, open(f'{OUT}/cards.json', 'w')); print('share cards: not in the playoffs, nothing to make'); return
    # this week's games (picks before kickoff, results once final) and last week's (results), so a "I went 3-1" card can still be shared
    # (the week being voted on is the first with a game that has both sides and is not final: the same rule as bracket.js)
    cur = next((w for w in PS['weeks'] if any(g['week'] == w and g['a'] is not None and g['b'] is not None and g['status'] != 'final' for g in PS['games'])), min(PS['current_week'], PS['weeks'][2])); weeks = [w for w in PS['weeks'] if w in (cur, cur - 1)]
    from playwright.async_api import async_playwright
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'], cwd=SITE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.2)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}), args=['--no-sandbox']); errs = []; keep = set()
            index = {}
            for week in weeks:
                n = n_games(week); scale = float(os.environ.get('CARD_SCALE', 2 if n <= 5 else 1.5))   # 2400 by 1260 keeps text sharp on a phone; six games (729 cards) are drawn at 1800 by 945 to keep the site small
                if not n or n > 6: print(f'share cards: {n} games in week {week}, nothing made'); continue
                pg = await b.new_page(viewport={'width': 1200, 'height': 900}, device_scale_factor=scale); pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
                await pg.goto(f'http://127.0.0.1:{port}/share/card.html?w={week}'); await pg.evaluate('window.__ready')
                games = await pg.evaluate('window.__games'); high = await pg.evaluate("document.getElementById('card').offsetHeight"); season = await pg.evaluate('window.__season'); final = all(g['status'] == 'final' for g in PS['games'] if g['id'] in games)
                d = f'{OUT}/{season}-w{week}'; keep.add(f'{season}-w{week}'); os.makedirs(d, exist_ok=True)
                codes = [] if index_only else (only if only else ['-'.join(c) for c in itertools.product('0ab', repeat=n)]); card = pg.locator('#card'); t0 = time.time()
                if only and not all(len(x.split('-')) == n for x in only): codes = []   # codes given for another week
                for code in codes:
                    await pg.evaluate(f'setPicks({json.dumps(code)})'); await card.screenshot(path=f'{d}/{code}.jpg', type='jpeg', quality=82)
                    open(f'{d}/{code}.html', 'w').write(page(season, week, code, sum(1 for x in code.split('-') if x in 'ab'), n, scale, final, high))
                json.dump({'season': season, 'week': week, 'games': games, 'cards': len(codes), 'final': final}, open(f'{d}/index.json', 'w'))
                index[str(week)] = {'games': games, 'final': final}
                await pg.close(); size = sum(os.path.getsize(f'{d}/{f}') for f in os.listdir(d)) // 1024
                print(f'share cards: {len(codes)} {"results " if final else ""}cards for week {week} ({n} games) in {time.time() - t0:.0f}s, {size} KB')
            for old in ([] if (only or index_only) else os.listdir(OUT)):   # older weeks are removed (on a full build)
                if os.path.isdir(f'{OUT}/{old}') and old not in keep: shutil.rmtree(f'{OUT}/{old}')
            json.dump({'season': int(PS['season']), 'weeks': index}, open(f'{OUT}/cards.json', 'w'))   # what the page reads to know which weeks have cards
            await b.close()
            if errs: print('share cards: page errors', errs[:2])
            assert not errs
    finally: srv.terminate()

if __name__ == '__main__': asyncio.run(main([a for a in sys.argv[1:] if not a.startswith('--')], '--index' in sys.argv))
