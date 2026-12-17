#!/usr/bin/env python3
"""The "Who you got?" share cards: one picture and one tiny page for every combination of picks on this week's playoff games.

A link preview (iMessage, WhatsApp, Slack) shows the picture named in the shared page's og:image, and a static site cannot draw a
picture per visitor. So every combination is drawn ahead of time: 3 choices a game (first franchise, second, no pick), 81 cards for
four games, 729 for six. Each is site/share/card.html photographed at 1200 by 630, so the card always matches the site's own numbers.

  python3 scripts/build_share_cards.py            # site/share/<season>-w<week>/<code>.jpg and .html, when the playoffs are on
  python3 scripts/build_share_cards.py a-b-0-a    # only these codes (for looking at one)

Nothing is written outside the playoffs. Last week's folder is removed, so the site carries one week of cards at a time.
"""
import sys, os, json, asyncio, itertools, shutil, subprocess, socket, time, html
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SITE = ROOT + '/site'; OUT = SITE + '/share'
ABS = 'https://vaibhavshrishail-bit.github.io/NYC-Dynasty-League/'
PS = json.load(open(SITE + '/data/postseason.json')) if os.path.exists(SITE + '/data/postseason.json') else {'phase': 'regular'}
N_GAMES = sum(1 for g in PS.get('games', []) if g['week'] == min(PS.get('current_week', 0), (PS.get('weeks') or [0, 0, 0])[2]) and g['a'] is not None and g['b'] is not None)
SCALE = float(os.environ.get('CARD_SCALE', 2 if N_GAMES <= 5 else 1.5))   # 2400 by 1260 keeps text sharp on a phone; six games (729 cards) are drawn at 1800 by 945 to keep the site small


def page(season, week, code, n_picked, n):
    img = f'{ABS}share/{season}-w{week}/{code}.jpg'; url = f'{ABS}share/{season}-w{week}/{code}.html'; dest = '../../playoffs.html#bv-h'
    title = f'Who you got? NYC Dynasty League playoffs, Week {week}'; desc = ('My picks are in. ' if n_picked == n else f'{n_picked} of {n} picked. ' if n_picked else '') + 'Tap to cast your vote.'
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>{html.escape(title)}</title><meta name="description" content="{html.escape(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="NYC Dynasty League"><meta property="og:title" content="{html.escape(title)}"><meta property="og:description" content="{html.escape(desc)}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{img}"><meta property="og:image:width" content="{int(1200 * SCALE)}"><meta property="og:image:height" content="{int(630 * SCALE)}"><meta property="og:image:alt" content="A card of this week's playoff games with projected scores, win chances and the sender's picks marked.">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="{img}">
<meta http-equiv="refresh" content="0; url={dest}"><link rel="canonical" href="{ABS}playoffs.html">
<style>body{{margin:0;background:#0a1222;color:#f2f4f8;font:18px/1.4 system-ui,sans-serif;text-align:center}}img{{max-width:100%;height:auto;display:block;margin:0 auto}}a{{color:#ffd24a}}p{{padding:16px}}</style></head>
<body><a href="{dest}"><img src="{code}.jpg" width="1200" height="630" alt="Who you got? This week's playoff games with the sender's picks marked."></a><p><a href="{dest}">Open the playoff bracket and vote</a></p>
<script>location.replace({json.dumps(dest)})</script></body></html>'''


async def main(only):
    if PS.get('phase') != 'playoffs': print('share cards: not in the playoffs, nothing to make'); return
    from playwright.async_api import async_playwright
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'], cwd=SITE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.2)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}), args=['--no-sandbox'])
            pg = await b.new_page(viewport={'width': 1200, 'height': 630}, device_scale_factor=SCALE); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))   # drawn at 2400 by 1260 so the text stays sharp on a phone
            await pg.goto(f'http://127.0.0.1:{port}/share/card.html'); await pg.evaluate('window.__ready')
            games = await pg.evaluate('window.__games'); week = await pg.evaluate('window.__week'); season = await pg.evaluate('window.__season'); n = len(games)
            if not n or n > 6: print(f'share cards: {n} games this week, nothing made'); await b.close(); return
            d = f'{OUT}/{season}-w{week}'
            for old in os.listdir(OUT):   # one week of cards at a time
                if os.path.isdir(f'{OUT}/{old}') and old != f'{season}-w{week}': shutil.rmtree(f'{OUT}/{old}')
            os.makedirs(d, exist_ok=True); codes = only or ['-'.join(c) for c in itertools.product('0ab', repeat=n)]; card = pg.locator('#card'); t0 = time.time()
            for code in codes:
                await pg.evaluate(f'setPicks({json.dumps(code)})'); await card.screenshot(path=f'{d}/{code}.jpg', type='jpeg', quality=82)
                open(f'{d}/{code}.html', 'w').write(page(season, week, code, sum(1 for x in code.split('-') if x in 'ab'), n))
            json.dump({'season': season, 'week': week, 'games': games, 'cards': len(codes)}, open(f'{d}/index.json', 'w'))
            await b.close(); size = sum(os.path.getsize(f'{d}/{f}') for f in os.listdir(d)) // 1024
            print(f'share cards: {len(codes)} cards for week {week} ({n} games) in {time.time() - t0:.0f}s, {size} KB' + (f'; page errors {errs[:2]}' if errs else ''))
            assert not errs
    finally: srv.terminate()

if __name__ == '__main__': asyncio.run(main(sys.argv[1:]))
