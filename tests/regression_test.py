#!/usr/bin/env python3
"""Regression checks for defects that were reported, reproduced and fixed. Each one tests the real outcome, not a click.

  python3 tests/regression_test.py            # serves site/ itself and runs in headless Chromium (add --webkit to also try WebKit if installed)

1. Both Race chart exports produce a real, non-blank PNG at least 1600px wide, and the button reports the result.
2. Twenty film switches leave exactly one franchise link, in step with the title, video and stage.
3. The image viewer keeps keyboard focus inside itself, blocks the page behind, closes on Escape and returns focus to its opener.
4. Every franchise's scenario link opens the War Room on that franchise, and the Draft link opens the Draft Room on it.
5. This week's win chance on a franchise page equals the Matchups page figure for the same game.
"""
import asyncio, sys, os, io, json, subprocess, struct, zlib, time as ZTIME, datetime as ZDATE
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT = 8771; U = f'http://localhost:{PORT}/'
fails = []
def ok(name, cond, detail=''):
    print(('ok   ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail and not cond else '')); 
    if not cond: fails.append(name)
def png_info(b):
    """width, height and whether the image has more than one colour, read from the PNG bytes without extra libraries"""
    assert b[:8] == b'\x89PNG\r\n\x1a\n'; w, h = struct.unpack('>II', b[16:24]); idat = b''; i = 8
    while i < len(b):
        n = struct.unpack('>I', b[i:i + 4])[0]; t = b[i + 4:i + 8]
        if t == b'IDAT': idat += b[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(idat); return w, h, len(set(raw[::997])) > 8
async def run(p, eng):
    b = await (p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}), args=['--no-sandbox']) if eng == 'chromium' else getattr(p, eng).launch())
    # The fan vote talks to a database; in tests every context gets a stand-in that counts votes in memory, so no test vote is ever sent.
    VOTES = {}; WHO = {}   # WHO[game][voter] = the franchise put on that vote (the pick'em), or None
    async def _votes(route):
        body = json.loads(route.request.post_data or '{}')
        if 'cast_vote' in route.request.url and body['p_voter'] not in VOTES.get(body['p_game'], {}) and len(VOTES.get(body['p_game'], {})) >= 20: return await route.fulfill(status=400, content_type='application/json', body=json.dumps({'code': 'P0001', 'message': 'vote_cap_reached'}))
        if 'cast_vote' in route.request.url: VOTES.setdefault(body['p_game'], {})[body['p_voter']] = (min(body['p_a'], body['p_b']), max(body['p_a'], body['p_b']), body['p_pick'])
        if 'cast_vote' in route.request.url: WHO.setdefault(body['p_game'], {})[body['p_voter']] = body.get('p_who')
        if '/pickem' in route.request.url: return await route.fulfill(status=200, content_type='application/json', body=json.dumps([{'who': w_, 'game_id': g_, 'a': VOTES[g_][v_][0], 'b': VOTES[g_][v_][1], 'pick': VOTES[g_][v_][2]} for g_, ws in WHO.items() for v_, w_ in ws.items() if w_ is not None and v_ in VOTES.get(g_, {})]))
        rows = {}
        for g_, vs in VOTES.items():
            for (a_, b_, pk) in vs.values(): rows[(g_, a_, b_, pk)] = rows.get((g_, a_, b_, pk), 0) + 1
        await route.fulfill(status=200, content_type='application/json', body=json.dumps([{'game_id': k[0], 'a': k[1], 'b': k[2], 'pick': k[3], 'n': n} for k, n in rows.items() if 'vote_tally' in route.request.url or k[0] == body.get('p_game')]))
    _newctx = b.new_context
    async def _ctx(*a_, **k_): cx_ = await _newctx(*a_, **k_); await cx_.route('**/*.supabase.co/**', _votes); return cx_
    b.new_context = _ctx
    _nc = b.new_context
    async def _open_ctx(**k):  # content checks read the whole page: every folding section open, picker expanded
        c_ = await _nc(**k); await c_.add_init_script("try{localStorage.setItem('nyc.openall','1')}catch(e){}"); return c_
    b.new_context = _open_ctx
    cx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True); await cx.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]')); pg = await cx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    c = json.load(open(ROOT + '/site/data/canonical.json')); wk = json.load(open(ROOT + '/site/data/weekly.json'))
    PS = json.load(open(ROOT + '/site/data/postseason.json')) if os.path.exists(ROOT + '/site/data/postseason.json') else {'phase': 'regular'}; POST = PS['phase'] != 'regular'   # the War Room's scenario tools exist only in the regular season; in the postseason the same tab is the bracket
    await pg.goto(U + 'universe.html', wait_until='load'); await pg.wait_for_selector('[data-save]', timeout=20000)
    for i, nm in enumerate(['playoff-race.png', 'power-rankings.png']):
        try:
            await pg.locator('[data-save]').nth(i).click(); await pg.wait_for_selector('dialog#lb[open] img', timeout=15000)
            async with pg.expect_download(timeout=15000) as d: await pg.click('#lb a[download]')
            dl = await d.value; path = await dl.path(); w, h, varied = png_info(open(path, 'rb').read()); txt = await pg.locator('[data-save]').nth(i).inner_text()
            ok(f'{eng}: chart export {nm} is a real image', dl.suggested_filename == nm and w >= 1600 and h >= 600 and varied, f'{w}x{h} varied={varied}'); ok(f'{eng}: the exported image opens whole on the screen with a close button', await pg.evaluate("(()=>{const im=document.querySelector('#lb img'),r=im.getBoundingClientRect();return r.width>100&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1&&!!document.getElementById('lbx')})()"), txt); await pg.click('#lbx'); await pg.wait_for_timeout(150)
        except Exception as e: ok(f'{eng}: chart export {nm} is a real image', False, str(e)[:120])
    await pg.goto(U + 'cinematics/', wait_until='load'); await pg.wait_for_selector('#grid button', timeout=20000); n = await pg.locator('#grid button').count()
    for k in range(20): await pg.locator('#grid button').nth(k % min(n, 3)).click(); await pg.wait_for_timeout(40)
    st = await pg.evaluate("({n:document.querySelectorAll('#stage a').length,href:document.querySelector('#stage a').getAttribute('href'),slug:document.getElementById('stage').dataset.slug,src:document.getElementById('v').getAttribute('src'),title:document.getElementById('vt').textContent})")
    ok(f'{eng}: twenty film switches leave one correct link', st['n'] == 1 and st['href'].endswith('f=' + st['slug']) and st['src'].startswith(st['slug']), json.dumps(st))
    await pg.goto(U + 'archives.html', wait_until='load'); await pg.wait_for_selector('a[data-lb]', state='attached', timeout=20000); await pg.evaluate("document.querySelectorAll('details').forEach(d=>d.open=true)")
    op = pg.locator('a[data-lb]').first; await op.scroll_into_view_if_needed(); await op.focus(); await pg.keyboard.press('Enter'); await pg.wait_for_selector('dialog#lb[open]', timeout=5000); inside = []
    for key in ['Tab'] * 9 + ['Shift+Tab'] * 5: await pg.keyboard.press(key); inside.append(await pg.evaluate("!!document.activeElement.closest('#lb')"))
    ok(f'{eng}: viewer keeps keyboard focus inside', all(inside)); ok(f'{eng}: page behind the viewer is blocked', await pg.evaluate("!!document.elementFromPoint(195,700).closest('#lb')"))
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(250); ok(f'{eng}: Escape closes the viewer and focus returns to the opener', await pg.evaluate("!document.getElementById('lb') && document.activeElement.hasAttribute('data-lb')"))
    bad = []
    for f in c['franchises']:
        await pg.goto(U + 'franchise.html?f=' + f['slug'], wait_until='load'); await pg.wait_for_selector('a[href^="playoffs.html?f="]', timeout=20000)
        hrefs = await pg.evaluate("[...document.querySelectorAll('a[href^=\"playoffs.html\"],a[href^=\"draft.html\"]')].filter(a=>!a.closest('.nav,.tabbar,.subnav,nav')).map(a=>a.getAttribute('href'))")
        if not hrefs or any('f=' + f['slug'] not in h for h in hrefs if 'layer' not in h): bad.append((f['slug'], hrefs))
        if f['slug'] in ('vaibhav', 'alan'):
            await pg.locator('a[href^="playoffs.html?f="]').first.click(); await pg.wait_for_selector('.pk [aria-pressed=true], #pk [aria-pressed=true]', timeout=20000, state='attached')   # in the playoffs this picker is hidden (the bracket's name step replaces it); the page still opens on the linked franchise
            sel = (await pg.locator('.pk [aria-pressed=true], #pk [aria-pressed=true]').first.text_content()).strip()
            if sel.lower() != f['manager'].lower() or f'f={f["slug"]}' not in pg.url: bad.append((f['slug'], 'opened on ' + sel))
            await pg.go_back(); await pg.wait_for_timeout(300)
            if f'f={f["slug"]}' not in pg.url: bad.append((f['slug'], 'back lost context'))
    ok(f'{eng}: all twelve franchise pages carry their franchise into the War Room and Draft Room', not bad, json.dumps(bad)[:300])
    pv = wk.get('preview') or {}; g = (pv.get('games') or [None])[0]
    if g:
        fa = next(f for f in c['franchises'] if f['roster_id'] == g['a']); want = (g.get('live_forecast') or g)['win'][0]
        await pg.goto(U + 'franchise.html?f=' + fa['slug'], wait_until='load'); await pg.wait_for_selector('#fst', timeout=20000, state='attached'); await pg.wait_for_timeout(1500)
        cell = await pg.evaluate("(()=>{const s=[...document.querySelectorAll('small.basis')].find(x=>/lineup forecast/.test(x.textContent));return s?s.parentElement.textContent:''})()")
        num = ''.join(ch for ch in cell.split('lineup')[0] if ch.isdigit() or ch in '<>.')
        exp = '>99' if want > .995 else '<1' if want < .005 else str(int(want * 100 + 0.5))   # the page's own rounding rule (halves round up, as in JavaScript)
        if cell: ok(f'{eng}: franchise page shows the same win chance as Matchups for this week', num == exp, f'page {cell!r} vs matchups {want}')
        else: print(f'  not run: {eng} franchise page win chance (the page shows no lineup forecast for this franchise: its game is not this week, or the season is over)')
    # ---- rooting guide and scenario compare ----
    L_ = json.load(open(ROOT + '/site/data/league.json')); gms = L_['schedule'].get(str(L_['current_week'])) or []
    if gms and not POST:
        me = next(f for f in c['franchises'] if f['roster_id'] == c['standings'][c['playoff_teams']]); await pg.goto(U + 'playoffs.html?f=' + me['slug'], wait_until='load'); await pg.wait_for_selector('#SIM table.sg2 tbody tr', timeout=60000)
        ok(f'{eng}: War Room simulator lists every game of the week as a two-sided card and all twelve franchises in the results table', await pg.locator('#SIM .gc').count() == len(gms) and await pg.locator('#SIM table.sg2 tbody tr').count() == 12)
        gy = await pg.evaluate("(()=>{const g=document.querySelector('#SIM .ggrid2').getBoundingClientRect(),t=document.querySelector('#SIM table.sg2').getBoundingClientRect();return [g.bottom,t.top]})()")
        ok(f'{eng}: on a phone the results table starts directly under the game picker (no scrolling away to see what a pick did)', 0 <= gy[1] - gy[0] < 140, str(gy))
        before = await pg.inner_text('#SIM table.sg2 tr.on .in'); await pg.locator('#SIM .gc.mine .gs').first.click(); await pg.wait_for_timeout(900); st = await pg.inner_text('#state')
        ok(f'{eng}: picking a result shows the before and after for the chosen franchise in the sticky bar, with a clear button', '→' in st and me['manager'] in st and await pg.locator('#rs1').count() == 1 and await pg.locator('#SIM .gs.won').count() == 1 and await pg.locator('#SIM table.sg2 th.dl').count() == 1, st)
        await pg.locator('#SIM .gs.won').click(); await pg.wait_for_timeout(700); ok(f'{eng}: tapping the same side again undoes the pick', await pg.locator('#state .sb').count() == 0 and await pg.inner_text('#SIM table.sg2 tr.on .in') == before)
        ok(f'{eng}: the War Room fits a 390px screen and is under 7,000px tall', await pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1&&document.documentElement.scrollHeight<7000"), str(await pg.evaluate("document.documentElement.scrollHeight")))
    # ---- the postseason tower (the Playoffs tab once the regular season is over) ----
    if POST:
        await pg.goto(U + 'playoffs.html', wait_until='load'); await pg.wait_for_selector('#BK .bk-g', timeout=30000); await pg.wait_for_timeout(500)
        ok(f'{eng}: the bracket draws all twelve games in two realms with all twelve seeds, and fits the phone', await pg.locator('#BK .bk-g').count() == 12 and await pg.locator('#BK .bk-sum .bk-ch').count() == 6 and await pg.locator('#BK .bk-pit .bk-ch').count() == 6 and await pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
        shown = await pg.evaluate("Object.fromEntries([...document.querySelectorAll('#BK .bk-g')].map(e=>[e.id.slice(3),[...e.querySelectorAll('.bk-s[data-rid]')].map(x=>+x.dataset.rid)]))")
        ok(f'{eng}: every game in the bracket shows exactly the franchises postseason.json gives it', all(sorted(shown.get(g['id'], [])) == sorted(x for x in (g['a'], g['b']) if x is not None) for g in PS['games']), json.dumps(shown)[:300])
        ok(f'{eng}: no name or score in the bracket is cut off', await pg.evaluate("[...document.querySelectorAll('#BK .bk-s strong,#BK .bk-v,#BK .bk-ch strong')].every(e=>e.scrollWidth<=e.clientWidth+1)"), str(await pg.evaluate("[...document.querySelectorAll('#BK .bk-s strong,#BK .bk-v,#BK .bk-ch strong')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent).slice(0,6)")))
        ok(f'{eng}: connector lines are drawn in both realms and start and end on the tiles', await pg.evaluate("[...document.querySelectorAll('#BK .bk-ln')].every(s=>s.querySelectorAll('path').length>=6)"))
        und = next((g for g in PS['games'] if g['status'] != 'final' and g['a'] is not None and g['b'] is not None), None)
        if und:
            await pg.locator(f"#bk-{und['id']} .bk-more, button#bk-{und['id']}").first.click(); await pg.wait_for_selector('.bs-p', timeout=5000)
            ok(f'{eng}: a game opens a sheet with both franchises, what the result decides, and focus inside it', await pg.locator('.bs-p .bs-t').count() == 2 and await pg.locator('.bs-p .bs-st p').count() == 2 and await pg.evaluate("document.querySelector('.bs-p').contains(document.activeElement)"))
            if await pg.locator('.bs-p details[data-lu]').count():
                await pg.locator('.bs-p details[data-lu] > summary').first.click(); await pg.wait_for_timeout(250)
                ok(f'{eng}: in the sheet the vote sits above the two franchises, each franchise opens to its starting lineup (slot, player, NFL game, a number), and "Detailed Lineups & Scores" goes straight to that game', await pg.evaluate("(()=>{const p=document.querySelector('.bs-p'),v=p.querySelector('.bv-g'),d=[...p.querySelectorAll('details[data-lu]')],li=[...d[0].querySelectorAll('li')],a=[...p.querySelectorAll('.bs-a a')].find(x=>/Detailed Lineups & Scores/.test(x.textContent));return d.length===2&&d[0].open&&(!v||(v.compareDocumentPosition(d[0])&4))&&li.length>=8&&li.every(x=>x.querySelector('i').textContent&&x.querySelector('b').textContent&&x.querySelector('em').textContent!=='')&&li.some(x=>/ (at|vs) /.test(x.querySelector('small')?.textContent||''))&&!!a&&/^week\\.html#m\\d+$/.test(a.getAttribute('href'))&&!p.querySelector('.bs-a .btn.solid')&&[...p.querySelectorAll('.bs-lu li b,.bs-lu li small,.bs-t strong')].every(e=>e.scrollWidth<=e.clientWidth+1)})()"))
            else: print(f'  not run: {eng} lineup fold in the sheet (this game has no lineup preview)')
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
            ok(f'{eng}: Escape closes the sheet and returns focus to the game', await pg.locator('.bs-p').count() == 0 and await pg.evaluate(f"!!document.activeElement.closest('#bk-{und['id']}')"))
            ok(f'{eng}: there is one bracket view (no "My picks" switch), and nothing on it is decided that Sleeper has not decided', await pg.locator('#BK [data-mode], #BK [data-pick], #BK .bk-seg').count() == 0 and await pg.locator('#BK .bk-s.hyp').count() == 0)
        # the fan vote, cast on the bracket itself
        # picks lock five minutes before the first NFL game of the week; the vote checks only run while the week is still open (with thirty minutes to spare)
        NF = json.load(open(ROOT + '/site/data/nfl.json')) if os.path.exists(ROOT + '/site/data/nfl.json') else {}
        def lock_ms(w):
            ts = [(ZDATE.datetime.fromisoformat(x['kickoff'].replace('Z', '+00:00')).timestamp() * 1000 - 300000) if x.get('kickoff') else ZDATE.datetime.fromisoformat(x['date'] + 'T17:00:00+00:00').timestamp() * 1000 for x in ((NF.get('weeks') or {}).get(str(w)) or {}).get('games', []) if x.get('kickoff') or x.get('date')]
            return min(ts) if ts else None
        vw = next((w for w in PS['weeks'] if any(g['week'] == w and g['a'] is not None and g['b'] is not None and g['status'] != 'final' for g in PS['games'])), None); lk = lock_ms(vw) if vw else None
        vg = next((g for g in PS['games'] if g['status'] != 'final' and g['a'] is not None and g['b'] is not None and g['week'] == vw and not (g['pa'] or g['pb'])), None) if (lk is None or ZTIME.time() * 1000 < lk - 1800000) else None
        if vw and lk:
            cxl = await b.new_context(viewport={'width': 390, 'height': 844}); await cxl.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]')); await cxl.add_init_script(f"Date.now=()=>{int(lk) + 60000}")
            pl = await cxl.new_page(); await pl.goto(U + 'playoffs.html', wait_until='load'); await pl.wait_for_selector('#BK .bk-g', timeout=30000); await pl.wait_for_timeout(1500)
            ok(f'{eng}: one minute after the lock (five minutes before the first NFL game of the week) no game takes a vote, and the week\'s games say picks are locked', await pl.evaluate("document.querySelectorAll('#BK [data-vote]').length===0&&[...document.querySelectorAll('#BK .bk-g.vg.st-now .bk-vl')].every(e=>/Picks locked/.test(e.textContent))&&!document.querySelector('#BK [data-next]')"))
            await cxl.close()
        if vw and not vg: print(f'  not run: {eng} vote checks (week {vw} picks are locked or its games have started)')
        if vg:
            wkg = [g for g in PS['games'] if g['week'] == vg['week'] and g['a'] is not None and g['b'] is not None]; sel = f"#bk-{vg['id']}"
            await pg.goto(U + 'playoffs.html', wait_until='load'); await pg.wait_for_selector(f"{sel} [data-vote]", timeout=30000); await pg.wait_for_timeout(500)
            ok(f'{eng}: every game of the round takes votes on its bracket card, there is no separate vote panel, and the split is hidden until this browser has voted', await pg.locator('#BK .bk-g.vg [data-vote]').count() == 2 * len(wkg) and await pg.locator('#BK .bv').count() == 0 and await pg.locator(f"{sel} .bk-vb").count() == 0 and 'Tap a team to vote' in await pg.locator(f"{sel} .bk-vl").text_content())
            ok(f'{eng}: the page opens on "Who are you?" with all twelve names, no Following picker, and no dock over the names', await pg.evaluate("(()=>{const s=document.querySelector('#BK #bk-id'),p=document.getElementById('pk');return !!s&&/Who are you\\?/.test(s.textContent)&&s.querySelectorAll('[data-who]').length===12&&(!p||getComputedStyle(p).display==='none')&&!document.querySelector('#BK .bk-dock')&&[...s.querySelectorAll('[data-who] span')].every(e=>e.scrollWidth<=e.clientWidth+1)})()"))
            await pg.locator(f"{sel} [data-vote='{vg['id']}:{vg['a']}']").click(); await pg.wait_for_timeout(700)
            ok(f'{eng}: a tap on a team before choosing a name saves nothing and asks for the name', len(VOTES.get(vg['id'], {})) == 0 and await pg.evaluate("(()=>{const s=document.querySelector('#BK #bk-id');return s.classList.contains('nudge')&&/Tap your name first/.test(s.textContent)&&!!document.activeElement.closest('#bk-id')})()"))
            await pg.locator(f"#BK #bk-id [data-who='{vg['b']}']").click(); await pg.wait_for_timeout(700)
            ok(f'{eng}: choosing the name saves the held pick under that franchise, shows "You are picking as", and lists it on the board', len(VOTES.get(vg['id'], {})) == 1 and list(WHO[vg['id']].values())[0] == vg['b'] and await pg.evaluate(f"(()=>{{const s=document.querySelector('#BK #bk-id');return s.classList.contains('set')&&/You are picking as/i.test(s.textContent)&&document.querySelectorAll('#BK .pe-l li.me').length===1&&localStorage.getItem('nyc.team')==={json.dumps(next(f['slug'] for f in c['franchises'] if f['roster_id'] == vg['b']))}}})()"), json.dumps(WHO))
            ok(f'{eng}: a tap casts one vote, marks it, shows the split, and keeps focus on the button', await pg.evaluate(f"(()=>{{const b=document.querySelector(\"{sel} [data-vote='{vg['id']}:{vg['a']}']\");return b.getAttribute('aria-pressed')==='true'&&document.activeElement===b&&!!document.querySelector('{sel} .bk-vb')&&/^1 of 1 for /.test(document.querySelector('{sel} .bk-vl').textContent.trim())&&/^1 of {len(wkg)} picked/.test(document.querySelector('#BK .bk-dock').textContent)&&getComputedStyle(document.querySelector('#BK .bk-dock')).position==='sticky'}})()") and len(VOTES.get(vg['id'], {})) == 1)
            await pg.locator(f"{sel} [data-vote='{vg['id']}:{vg['b']}']").click(); await pg.wait_for_timeout(500)
            ok(f'{eng}: tapping the other side changes the vote and does not add a second one', len(VOTES.get(vg['id'], {})) == 1 and list(VOTES[vg['id']].values())[0][2] == vg['b'] and await pg.evaluate(f"/^1 of 1 for /.test(document.querySelector('{sel} .bk-vl').textContent.trim())"))
            # another manager votes from another phone while this page stays open: coming back to the tab shows it without a reload
            og = next(g for g in wkg if g['id'] != vg['id']); ow = next(f['roster_id'] for f in c['franchises'] if f['roster_id'] not in (vg['a'], vg['b'])); VOTES.setdefault(og['id'], {})['other-phone-0001'] = (min(og['a'], og['b']), max(og['a'], og['b']), og['a']); WHO.setdefault(og['id'], {})['other-phone-0001'] = ow
            await pg.wait_for_timeout(4200); await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await pg.wait_for_timeout(900)
            ok(f"{eng}: the pick'em board picks up another manager's vote without a reload", await pg.locator('#BK .pe-l li').count() == 2, await pg.inner_text('#BK .pe-l'))
            del VOTES[og['id']]['other-phone-0001']; del WHO[og['id']]['other-phone-0001']; await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await pg.wait_for_timeout(900)
            await pg.reload(wait_until='load'); await pg.wait_for_selector(f"{sel} [data-vote]", timeout=30000); await pg.wait_for_timeout(600)
            ok(f'{eng}: the vote is still marked after a reload, and nothing on the vote cards is cut off', await pg.evaluate(f"document.querySelector(\"{sel} [data-vote='{vg['id']}:{vg['b']}']\").getAttribute('aria-pressed')==='true'&&document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('#BK .bk-g.vg strong,#BK .bk-g.vg .bk-v')].every(e=>e.scrollWidth<=e.clientWidth+1)"))
            ok(f'{eng}: nowhere does the page count votes against the cap', not await pg.evaluate("/\\d+ of 20 votes/.test(document.querySelector('#BK').textContent)"))
            # changing the name moves this browser's open picks to the new franchise
            await pg.locator('#id-change').click(); await pg.wait_for_timeout(300); await pg.locator(f"#BK #bk-id [data-who='{vg['a']}']").click(); await pg.wait_for_timeout(800)
            ok(f"{eng}: 'Not you?' reopens the names, and choosing another moves the open picks to it", list(WHO[vg['id']].values())[0] == vg['a'] and await pg.evaluate("document.querySelectorAll('#BK .pe-l li').length===1&&document.querySelectorAll('#BK .pe-l li.me').length===1&&/^0\\s*pts/i.test(document.querySelector('#BK .pe-l li b').textContent)&&/1 pick in/.test(document.querySelector('#BK .pe-l li').textContent)"), json.dumps(WHO))
            # the share card: the link carries this browser's picks, and the picture and page for that exact combination are on the site
            cdir = f"{ROOT}/site/share/{PS['season']}-w{vg['week']}"
            if os.path.exists(cdir + '/index.json'):
                order = json.load(open(cdir + '/index.json'))['games']; first = True
                for g in wkg:   # vote on the rest, so the dock turns into the share button
                    if g['id'] != vg['id']: await pg.locator(f"#bk-{g['id']} [data-vote='{g['id']}:{g['a']}']").click(); await pg.wait_for_timeout(250)
                code = '-'.join('b' if i == vg['id'] else 'a' for i in order)
                await pg.wait_for_selector('#BK .bk-dock #bv-share', timeout=5000)
                await pg.evaluate("window.__shared=null;navigator.share=(d)=>{window.__shared=d;return Promise.resolve()}"); await pg.locator('#bv-share').click(); await pg.wait_for_timeout(300); sh = await pg.evaluate('window.__shared') or {}
                if not os.path.exists(cdir + f'/{code}.jpg'): subprocess.run([sys.executable, ROOT + '/scripts/build_share_cards.py', code], check=False, capture_output=True, cwd=ROOT)   # the scheduled run lists the cards without drawing them; draw the one being checked
                pagef = cdir + f'/{code}.html'; ph = open(pagef).read() if os.path.exists(pagef) else ''
                ok(f'{eng}: once every game is picked the dock becomes "Share my picks", which hands the phone a link (and nothing else) to the card for exactly these picks; that card and its preview page exist', (await pg.locator('#bv-share').text_content()).strip() == 'Share my picks' and 'text' not in sh and 'title' not in sh and sh.get('url', '').endswith(f"/share/{PS['season']}-w{vg['week']}/{code}.html") and os.path.getsize(cdir + f'/{code}.jpg') > 20000 and f'{code}.jpg"' in ph and 'og:image:width" content="2400"' in ph and 'playoffs.html' in ph and sorted(order) == sorted(g['id'] for g in wkg), sh.get('url'))
                ok(f'{eng}: the dock stays on screen above the tab bar and does not cover it', await pg.evaluate("(()=>{const d=document.querySelector('#BK .bk-dock').getBoundingClientRect(),t=document.querySelector('.tabbar'),tr=t&&getComputedStyle(t).position==='fixed'?t.getBoundingClientRect().top:innerHeight;return d.bottom<=tr+1&&d.top>=0&&d.right<=innerWidth+1})()"))
            else: print(f'  not run: {eng} share card (no cards built for week {vg["week"]}; run scripts/build_share_cards.py)')
            # the cap: twenty other browsers have voted; this one is told the game is full and its tap changes nothing
            await pg.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('nyc.myvotes.')||k.startsWith('nyc.pickem.')||k==='nyc.voter').forEach(k=>localStorage.removeItem(k))"); VOTES.clear(); WHO.clear(); VOTES[vg['id']] = {f'other-browser-{i:04d}': (min(vg['a'], vg['b']), max(vg['a'], vg['b']), vg['a'] if i % 2 else vg['b']) for i in range(20)}
            await pg.reload(wait_until='load'); await pg.wait_for_selector(f"{sel} .bk-vl", timeout=30000); await pg.wait_for_timeout(900)
            ok(f'{eng}: a game with twenty votes says voting is full, shows the split, and has no vote buttons', await pg.evaluate(f"(()=>{{const g=document.querySelector('{sel}');return /Voting is full · Tied, 10 each/.test(g.querySelector('.bk-vl').textContent)&&!g.querySelector('[data-vote]')&&!!g.querySelector('.bk-vb')}})()") and len(VOTES[vg['id']]) == 20)
            await pg.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('nyc.myvotes.')||k.startsWith('nyc.pickem.')||k==='nyc.voter').forEach(k=>localStorage.removeItem(k))"); VOTES.clear(); WHO.clear()
        # hype films: a game with a film on file plays it in its sheet
        hy = json.load(open(ROOT + '/site/hype/hype.json')) if os.path.exists(ROOT + '/site/hype/hype.json') else {'films': {}}
        hg = next((g for g in PS['games'] if g['id'] in hy['films'] and hy['films'][g['id']]['a'] == g['a'] and hy['films'][g['id']]['b'] == g['b']), None)
        if hg:
            await pg.goto(U + 'playoffs.html', wait_until='load'); await pg.wait_for_selector(f"#bk-{hg['id']} .bk-film", timeout=30000); await pg.locator(f"#bk-{hg['id']} .bk-film").click(); await pg.wait_for_selector('.bs-p video', timeout=5000)
            ok(f'{eng}: a game with a hype film has a Film button on its bracket card that opens the film, with a poster and controls', await pg.evaluate("(()=>{const v=document.querySelector('.bs-p video');return v.controls&&!!v.poster&&/\\.mp4$/.test(v.querySelector('source').getAttribute('src'))})()"))
            await pg.keyboard.press('Escape')
        else: print(f'      ({eng}: no hype film on file for a current pairing; the film check did not run)')
        s7 = PS['seeds'][6]; await pg.locator(f"#BK .bk-ch[data-focus='{s7}']").click(); await pg.wait_for_timeout(300)
        ok(f'{eng}: tapping a seed follows that franchise: its path card appears and its lines are marked', await pg.locator('#BK .bk-path').count() == 1 and await pg.locator('#BK .bk-ln path.on').count() >= 1)
        ok(f'{eng}: the bracket page makes no recommendation', not await pg.evaluate("/\\b(should start|must start|sit him|start him|pick up|trade for|buy low|sell high)\\b/i.test(document.getElementById('BK').innerText)"))
        # later stages, from made-up results laid over the real bracket (the real file is never changed)
        for stage in ('w16', 'w17', 'done'):
            if PS['phase'] == 'complete' or any(g['status'] == 'final' for g in PS['games'] if g['round'] > 1): break
            fx = '/tmp/ps_' + stage + '.json'; subprocess.run(['node', ROOT + '/tests/make_postseason_stage.mjs', stage, ROOT + '/site/data/postseason.json', fx], check=True, capture_output=True, cwd=ROOT); body = open(fx).read()
            cxs = await b.new_context(viewport={'width': 390, 'height': 844}); await cxs.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]')); await cxs.route('**/data/postseason.json*', (lambda bb: (lambda r: r.fulfill(status=200, content_type='application/json', body=bb)))(body))
            ps_ = await cxs.new_page(); errs_ = []; ps_.on('pageerror', lambda e: errs_.append(str(e)[:160])); bad_ = []
            for u_ in ('playoffs.html', 'index.html', 'franchise.html?f=' + c['franchises'][0]['slug'], 'week.html'):
                await ps_.goto(U + u_, wait_until='load'); await ps_.wait_for_timeout(1500)
                if 'could not be loaded' in await ps_.inner_text('body'): bad_.append(u_ + ' did not load')
                if not await ps_.evaluate('document.documentElement.scrollWidth<=innerWidth+1'): bad_.append(u_ + ' wider than the phone')
            if stage == 'done':   # the pick'em scores 10, 20 and 40 points by week, plus 1 for a perfect week: one franchise called C1, C3 and C6 right and T5 wrong
                gd = {g['id']: g for g in json.loads(body)['games']}; VOTES.clear(); WHO.clear(); pw = c['franchises'][0]['roster_id']
                for gid_, right_ in (('C1', True), ('C3', True), ('C6', True), ('T5', False)):
                    g_ = gd[gid_]; VOTES[gid_] = {'pickem-voter-0001': (min(g_['a'], g_['b']), max(g_['a'], g_['b']), g_['won'] if right_ else g_['lost'])}; WHO[gid_] = {'pickem-voter-0001': pw}
                pw2 = c['franchises'][1]['roster_id']   # a second franchise calls every Week 15 game right and nothing else
                for g_ in (x for x in gd.values() if x['week'] == PS['weeks'][0]): VOTES.setdefault(g_['id'], {})['pickem-voter-0002'] = (min(g_['a'], g_['b']), max(g_['a'], g_['b']), g_['won']); WHO.setdefault(g_['id'], {})['pickem-voter-0002'] = pw2
            await ps_.goto(U + 'playoffs.html', wait_until='load'); await ps_.wait_for_selector('#BK .bk-g', timeout=30000)
            if stage == 'done':
                await ps_.wait_for_selector('#BK .pe-l li', timeout=8000)
                ok(f"{eng}: the pick'em adds up across the weeks at 10, 20 and 40 a pick, with +1 for a perfect week: right in Weeks 15, 16 and 17 with one miss is 70, and a clean Week 15 alone is 41", await ps_.evaluate("(()=>{const l=[...document.querySelectorAll('#BK .pe-l li')];return l.length===2&&/^70\\s*pts/i.test(l[0].querySelector('b').textContent)&&/3–1/.test(l[0].textContent)&&!/perfect/.test(l[0].textContent)&&/^41\\s*pts/i.test(l[1].querySelector('b').textContent)&&/1 perfect week/.test(l[1].textContent)})()"), await ps_.inner_text('#BK .pe-l'))
                ok(f"{eng}: once a week is locked the board shows each manager's picks for it on one small line, in the order of the key: right in green, wrong struck through, a game not picked says so", await ps_.evaluate("(()=>{const k=document.querySelector('#BK .pe-key'),r=document.querySelectorAll('#BK .pe-l li')[0];return !!k&&/Week \\d+ picks/i.test(k.textContent)&&r.querySelectorAll('.pe-pk s').length===3&&r.querySelectorAll('.pe-pk s.ok').length===1&&r.querySelectorAll('.pe-pk s.no').length===1&&r.querySelectorAll('.pe-pk s.none').length===1&&document.documentElement.scrollWidth<=innerWidth+1})()"), await ps_.inner_text('#BK .pe-l'))
                VOTES.clear(); WHO.clear()
            cut = await ps_.evaluate("[...document.querySelectorAll('#BK .bk-s strong,#BK .bk-v,#BK .bk-ch strong')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent).slice(0,6)")
            fxd = json.loads(body); crown = (await ps_.inner_text('#bk-crown strong')).strip().lower(); drain = (await ps_.inner_text('#bk-drain strong')).strip().lower()
            want_c = next(f['manager'] for f in c['franchises'] if f['roster_id'] == fxd['champion']).lower() if fxd.get('champion') else 'unclaimed'; want_l = next(f['manager'] for f in c['franchises'] if f['roster_id'] == fxd['toilet_loser']).lower() if fxd.get('toilet_loser') else 'still open'
            ok(f'{eng}: pretend stage {stage}: every page loads, nothing is cut off, and the crown and last place show what the file says', not errs_ and not bad_ and not cut and crown == want_c and drain == want_l, json.dumps([errs_, bad_, cut, crown, drain])[:300])
            await cxs.close()
    # ---- one franchise choice across every page ----
    pick = c['franchises'][3]; await pg.goto(U + 'draft.html', wait_until='load'); await pg.wait_for_selector('#pk .pk button', timeout=20000)
    await pg.locator(f'#pk .pk button[data-fid="{pick["roster_id"]}"]').click(); await pg.wait_for_timeout(300); bad = []
    for page, box in (('index.html', '#fbm'), ('week.html', '#fbw'), ('playoffs.html', '#pk'), ('draft.html', '#pk'), ('franchise.html', '#fb'), ('rivalry.html', '#fb'), ('universe.html', '#fc'), ('timeline.html', '#mef')):
        await pg.goto(U + page, wait_until='load')
        try: await pg.wait_for_selector(box + ' .pk [aria-pressed=true]', timeout=20000, state='attached')   # attached, not visible: in the playoffs the Playoffs tab hides this picker behind its own "Who are you?" step
        except Exception:
            if page == 'week.html' and not ((wk.get('preview') or {}).get('games')): continue   # no games this week (season over): Matchups opens on the last recap, which has no picker
            bad.append(page + ' (no picker)'); continue
        got = (await pg.locator(box + ' .pk [aria-pressed=true]').first.text_content()).strip()
        if got != pick['manager']: bad.append(f'{page} shows {got}')
        if await pg.locator(box + ' .pk button svg').count() != 12: bad.append(page + ' (crests missing)')
    ok(f'{eng}: a franchise picked on one page is selected on every other page, in the same picker with crests', not bad, '; '.join(bad))
    await pg.goto(U + 'rivalry.html?a=' + c['franchises'][0]['slug'] + '&b=' + c['franchises'][1]['slug'], wait_until='load'); await pg.wait_for_selector('#card', timeout=20000); await pg.wait_for_timeout(1500)
    ok(f'{eng}: the rivalry card paints at full width with content to the bottom edge', await pg.evaluate("(()=>{const cv=document.getElementById('card'),x=cv.getContext('2d');if(cv.width!==1080||cv.height<1200)return false;const d=x.getImageData(540,cv.height-6,1,1).data,t=x.getImageData(540,66,1,1).data;return d[3]===255&&(d[0]+d[1]+d[2])>60&&t[3]===255})()"))
    # ---- Teams tab: its own page, shown as selected; with a remembered franchise it opens that franchise ----
    await pg.evaluate("localStorage.removeItem('nyc.team')"); await pg.goto(U + 'index.html', wait_until='load'); await pg.wait_for_selector('.tabbar a', timeout=20000)
    await pg.locator('.tabbar a', has_text='Teams').click(); await pg.wait_for_selector('#grid a.card', timeout=20000)
    ok(f'{eng}: with no franchise chosen, Teams opens its own page with all twelve and the tab shows as selected', 'teams.html' in pg.url and await pg.locator('#grid a.card').count() == 12 and (await pg.locator('.tabbar a[aria-current=page]').inner_text()).strip() == 'Teams')
    await pg.locator('#pk .pk button[data-fid="%d"]' % c['franchises'][2]['roster_id']).click(); await pg.wait_for_selector('#hero .id h1', timeout=20000)
    await pg.goto(U + 'index.html', wait_until='load'); await pg.wait_for_selector('.tabbar a'); await pg.locator('.tabbar a', has_text='Teams').click(); await pg.wait_for_selector('#hero .id h1', timeout=20000)
    ok(f'{eng}: with a franchise chosen, Teams opens that franchise and the tab shows as selected', ('f=' + c['franchises'][2]['slug']) in pg.url and (await pg.locator('.tabbar a[aria-current=page]').inner_text()).strip() == 'Teams')
    await pg.goto(U + 'index.html', wait_until='load'); await pg.wait_for_selector('#thisweek .bm-g' if POST else '#thisweek .sb2', timeout=20000); await pg.wait_for_timeout(600)   # in the playoffs Pulse shows the bracket summary; waiting for the regular-season strip passed or failed by timing (Dec 17)
    ok(f'{eng}: Pulse draws its masthead, a scoreboard row for every franchise with crest and score, and stays under ten phone screens', await pg.locator('.top.mast').count() == 1 and (await pg.locator('#thisweek .bm-g').count() == sum(1 for g in PS['games'] if g['week'] == min(PS['current_week'], PS['weeks'][2])) and await pg.locator('#thisweek .bm-r').count() == 2 if POST else await pg.locator('#thisweek .sbr svg').count() == 12) and await pg.evaluate('document.documentElement.scrollHeight') < 8440 and 'could not be loaded' not in await pg.inner_text('body'))
    # ---- league bulletin ----
    import datetime as _dt; today = _dt.datetime.now(_dt.timezone(_dt.timedelta(hours=-5))).strftime('%Y-%m-%d')
    live_n = [n for n in c.get('notices', []) if not (n.get('show_from') and today < n['show_from']) and not ((n.get('show_until') or n.get('date')) and today > (n.get('show_until') or n.get('date')))]
    await pg.goto(U + 'index.html', wait_until='load'); await pg.wait_for_selector('#thisweek', timeout=20000); await pg.wait_for_timeout(1200)
    btxt = await pg.inner_text('#bulletin')
    ok(f'{eng}: Pulse shows every current league notice from the commissioner\'s file, above everything else', await pg.locator('#bulletin .bl.ev').count() == len(live_n) and all(n['title'] in btxt for n in live_n))
    # ---- a trade completed after the last build appears on Pulse, read from Sleeper in the browser ----
    import time as _tm; rs = [f['roster_id'] for f in c['franchises'][:2]]; pid = next(k for k, v in json.load(open(ROOT + '/site/data/player_log.json'))['players'].items() if v.get('own') and v['own']['roster_id'] == rs[0])
    fake = json.dumps([{'type': 'trade', 'status': 'complete', 'status_updated': int(_tm.time() * 1000) - 60000, 'roster_ids': rs, 'adds': {pid: rs[1]}, 'drops': {pid: rs[0]}, 'draft_picks': [{'season': '2029', 'round': 1, 'roster_id': rs[1], 'owner_id': rs[0], 'previous_owner_id': rs[1]}]}])
    cxt = await b.new_context(viewport={'width': 390, 'height': 844}); await cxt.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body=fake if '/transactions/%d' % c['current_week'] in r.request.url else '[]'))
    pt = await cxt.new_page(); et = []; pt.on('pageerror', lambda e: et.append(str(e))); await pt.goto(U + 'index.html', wait_until='load'); await pt.wait_for_selector('#thisweek', timeout=20000)
    try: await pt.wait_for_selector('#bulletin .bl.tr.maj:has-text("just in from Sleeper")', timeout=8000); ft = await pt.inner_text('#bulletin .bl.tr.maj:has-text("just in from Sleeper")')
    except Exception: ft = ''
    pname = json.load(open(ROOT + '/site/data/player_log.json'))['players'][pid]['n']
    ok(f'{eng}: a trade completed since the last build shows on Pulse straight from Sleeper, marked as such, with no page error', pname in ft and '2029 1st' in ft and not et, ft[:160] + str(et))
    await cxt.close()
    # ---- "today / yesterday" on a trade card counts calendar days in Eastern Time, not 24-hour blocks ----
    tr = [t for t in c.get('trades', []) if t.get('at')]
    if tr:
        t = max(tr, key=lambda x: x['at']); cxd = await b.new_context(viewport={'width': 390, 'height': 844}); await cxd.add_init_script('Date.now=()=>%d' % (t['at'] + 15 * 3600 * 1000)); await cxd.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
        pd = await cxd.new_page(); await pd.goto(U + 'index.html', wait_until='load'); await pd.wait_for_selector('#bulletin .bl.tr', timeout=20000); k = (await pd.inner_text('#bulletin .bl.tr .bl-k')).lower()
        from zoneinfo import ZoneInfo as _Z; d0 = _dt.datetime.fromtimestamp(t['at'] / 1000, _Z('America/New_York')).date(); d1 = _dt.datetime.fromtimestamp(t['at'] / 1000 + 15 * 3600, _Z('America/New_York')).date(); want = ['today', 'yesterday'][(d1 - d0).days]
        ok(f'{eng}: a trade card says today or yesterday by the calendar date in Eastern Time', want in k, f'{k} want {want}'); await cxd.close()
    # ---- a week whose first kickoff has passed goes live in the browser even if the build has not yet marked it in progress ----
    Wk = json.load(open(ROOT + '/site/data/weekly.json')); pvk = Wk.get('preview') or {}; starts = [x['start'] for gm in pvk.get('games', []) for x in (gm.get('timeline') or {}).get('windows', [])]
    if pvk.get('week') == c['current_week'] and starts:
        import calendar as _cal; t1 = min(_cal.timegm(_tm.strptime(x[:19], '%Y-%m-%dT%H:%M:%S')) for x in starts) * 1000 + 3600 * 1000
        cstale = dict(c); cstale['week_in_progress'] = False; sc = []
        for gm in pvk['games']:
            for k, l, pts in (('a', 'lineup_a', 11.11), ('b', 'lineup_b', 22.22)):
                ps = [x for x in gm[l] if not x.get('empty')]; sc.append({'roster_id': gm[k], 'points': pts, 'starters': [x['player_id'] for x in ps], 'players_points': {ps[0]['player_id']: pts} if ps else {}})
        cxk = await b.new_context(viewport={'width': 390, 'height': 844}); await cxk.add_init_script('Date.now=()=>%d' % t1)
        await cxk.route('**/data/canonical.json*', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(cstale)))
        await cxk.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(sc) if '/matchups/' in r.request.url else '[]'))
        pk = await cxk.new_page(); ek = []; pk.on('pageerror', lambda e: ek.append(str(e))); await pk.goto(U + 'week.html', wait_until='load')
        try: await pk.wait_for_selector('#livebar', timeout=15000); lb = await pk.inner_text('#livebar'); bt = await pk.inner_text('body')
        except Exception: lb = bt = ''
        ok(f'{eng}: after the first kickoff the page reads live scores from Sleeper even when the build still says the week has not started', 'Sleeper' in lb and '11.11' in bt and '22.22' in bt and not ek, lb + str(ek))
        await pk.goto(U + 'index.html', wait_until='load'); await pk.wait_for_selector('#thisweek', timeout=20000); await pk.wait_for_timeout(800); bt = await pk.inner_text('body')
        ok(f'{eng}: Pulse shows those live scores too', '11.11' in bt and '22.22' in bt and not ek, str(ek)); await cxk.close()
    # ---- rulebook page and its Pulse card ----
    rb = json.load(open(ROOT + '/src/config/rulebook.json')); cxr = await b.new_context(viewport={'width': 390, 'height': 844}); await cxr.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
    pr = await cxr.new_page(); er = []; pr.on('pageerror', lambda e: er.append(str(e))); await pr.goto(U + 'rules.html', wait_until='load'); await pr.wait_for_selector('#ballot', timeout=20000)
    nb = await pr.locator('#ballot .rb-b').count(); txt = await pr.inner_text('#rb'); wide = await pr.evaluate('document.documentElement.scrollWidth>innerWidth')
    ok(f'{eng}: rulebook page shows every ballot topic and rule section from the config, fits a phone, no page error', nb == len(rb['ballot']) and all(x['title'].lower() in txt.lower() for x in rb['ballot'] + rb['sections']) and 'Sleeper is set to' in txt and not wide and not er, f'{nb} {er}')
    bad = [w for w in ('should vote', 'recommend', 'better option is', 'we suggest') if w in txt.lower().replace('healthy or better option', '')]
    ok(f'{eng}: rulebook page takes no side on a vote', not bad, str(bad))
    await pr.goto(U + 'index.html', wait_until='load'); await pr.wait_for_selector('#bulletin .bl.rbk', timeout=20000); ok(f'{eng}: Pulse links to the League Lab', await pr.locator('#more a[href="lab.html"]').count() == 1, ''); ptx = await pr.inner_text('#bulletin .bl.rbk'); ok(f'{eng}: Pulse links to the rulebook and names the ballot topics', all(x['title'] in ptx for x in rb['ballot']) and not er, str(er)); await cxr.close()
    # ---- War Room seed grid, League Lab, ballot evidence ----
    LABJ = json.load(open(ROOT + '/site/data/lab.json')); cxl = await b.new_context(viewport={'width': 390, 'height': 844}); await cxl.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
    pl2 = await cxl.new_page(); el2 = []; pl2.on('pageerror', lambda e: el2.append(str(e)))
    if not c.get('regular_season_complete') and c['through_week'] < 14:
        await pl2.goto(U + 'playoffs.html', wait_until='load'); await pl2.wait_for_selector('#TB .w-row', timeout=40000); await pl2.wait_for_selector('details[data-f=record]', state='attached', timeout=20000); nrow = await pl2.locator('#SIM table.sg2 tbody tr').count(); ntx = await pl2.evaluate("document.body.textContent") + await pl2.evaluate("document.querySelector('details[data-f=record]').textContent")
        ok(f'{eng}: War Room shows seed-by-seed odds for all twelve, the confirmed Toilet Bowl odds and the model track record, and fits a phone', nrow == 12 and 'commissioner confirmed this format' in ntx.lower() and "favourite has won" in ntx.lower() and not await pl2.evaluate('document.documentElement.scrollWidth>innerWidth') and not el2, f'{nrow} {el2}')
    await pl2.goto(U + 'lab.html', wait_until='load'); await pl2.wait_for_selector('#bench .bw', state='attached', timeout=30000); ltx = await pl2.evaluate("document.getElementById('lab').textContent"); me = await pl2.evaluate("document.querySelector('.lb-r.on .nm').textContent"); mid = next(f['roster_id'] for f in c['franchises'] if f['manager'] == me)
    ok(f'{eng}: League Lab renders rating, schedules and bench with the page numbers matching the data file, fits a phone, no page error', str(LABJ['elo']['points'][-1]['r'][str(mid)]) in ltx and f"gave {LABJ['multiverse']['wins'][str(mid)][str(mid)]}" in ltx and f"{LABJ['bench']['eff'][str(c['season'])][str(mid)]}%" in ltx and not await pl2.evaluate('document.documentElement.scrollWidth>innerWidth') and not el2, str(el2))
    await pl2.wait_for_selector('#scores .sc-r', state='attached', timeout=20000); secs = await pl2.evaluate("['prof','elo','mv','scores','bench','dna','talent','draft','waivers','trades'].filter((i)=>!document.getElementById(i)||document.getElementById(i).textContent.length<80)")
    ok(f'{eng}: every League Lab section renders (rank profile, positions, talent, draft, waivers, trades, scores)', not secs and not el2, str(secs) + str(el2))
    vis = await pl2.evaluate("['prof','elo','mv','scores','bench','dna','talent','draft','waivers','trades','method'].filter((i)=>!document.getElementById(i).hidden)"); await pl2.select_option('#chap select', 'trades'); await pl2.wait_for_timeout(300); vis2 = await pl2.evaluate("['prof','elo','mv','scores','bench','dna','talent','draft','waivers','trades','method'].filter((i)=>!document.getElementById(i).hidden)")
    ok(f'{eng}: League Lab shows one chapter at a time and the chapter chips switch it', vis == ['prof'] and vis2 == ['trades'] and await pl2.evaluate('document.documentElement.scrollHeight') < 6000, f'{vis} {vis2}')
    bad2 = [w for w in ('should start', 'should trade', 'you should', 'recommend', 'target ') if w in ltx.lower()]; ok(f'{eng}: League Lab gives no advice', not bad2, str(bad2))
    ok(f'{eng}: multiverse diagonal equals real wins for every franchise (regular season)', all(LABJ['multiverse']['wins'][str(f['roster_id'])][str(f['roster_id'])] == sum(1 for r in f['results'] if r['result'] == 'W' and r['week'] <= LABJ['multiverse']['through_week']) for f in c['franchises']), '')
    await pl2.goto(U + 'rules.html', wait_until='load'); await pl2.wait_for_selector('.rb-ev h5', timeout=20000); ok(f'{eng}: each ballot topic shows what the records show, with no page error', await pl2.locator('.rb-ev h5').count() >= 2 and not el2, str(el2)); await cxl.close()
    # ---- team tags and patches (approved original set) ----
    BD = json.load(open(ROOT + '/src/nfl-badges/badges.json')); appjs = open(ROOT + '/site/assets/app.js').read()
    ok(f'{eng}: all 32 teams have a badge and the site copy matches the approved set', len(BD) == 32 and all(json.dumps(v['emblem'])[1:-1] in appjs for v in BD.values()))
    await pg.goto(U + 'franchise.html?f=' + c['franchises'][0]['slug'], wait_until='load'); await pg.wait_for_selector('.pl .nb', timeout=20000); await pg.wait_for_timeout(800)
    tg = await pg.evaluate("(()=>{const e=document.querySelector('.pl .nb');return [e.textContent.trim(),getComputedStyle(e).fontFamily.split(',')[0].replace(/[\"']/g,''),e.querySelector('svg,img')?1:0]})()")
    ok(f'{eng}: beside a player name the tag is the abbreviation alone, in that team\'s typeface', tg[0] in BD and tg[1] == BD[tg[0]]['font'] and tg[2] == 0, str(tg))
    await pg.locator('.pl[data-pid]').first.click(); await pg.wait_for_selector('#pi .np svg', timeout=10000)
    ok(f'{eng}: the player panel shows the large patch with its emblem and a text name for screen readers', await pg.locator('#pi .np svg').count() == 1 and bool(await pg.get_attribute('#pi .np', 'aria-label'))); await pg.keyboard.press('Escape')
    # ---- pick history ----
    PC = c.get('pick_chains') or {}; cur = {f"{pk['season']}-{pk['round']}-{pk['original_roster']}": f['roster_id'] for f in c['franchises'] for pk in f['future_picks']}
    ok(f'{eng}: every future pick has a chain that ends at its current holder', set(PC) == set(cur) and all(PC[k]['holder'] == cur[k] and (PC[k]['steps'][-1]['to'] if PC[k]['steps'] else PC[k]['original']) == cur[k] for k in PC if PC[k]['complete']))
    ok(f'{eng}: a chain marked complete is unbroken from the original owner', all(not ch['complete'] or all(st['from'] == (ch['steps'][i - 1]['to'] if i else ch['original']) for i, st in enumerate(ch['steps'])) for ch in PC.values()))
    long = max(PC, key=lambda k: len(PC[k]['steps'])) if PC else None
    if long and PC[long]['steps']:
        await pg.goto(U + 'draft.html', wait_until='load'); await pg.wait_for_selector('[data-yr]', timeout=20000); await pg.locator(f'[data-yr="{PC[long]["season"]}"]').click(); await pg.wait_for_selector(f'[data-chain="{long}"]')
        await pg.locator(f'[data-chain="{long}"]').first.click(); await pg.wait_for_selector('#pc #pch', timeout=10000); await pg.wait_for_timeout(300)
        byR = {f['roster_id']: f['manager'] for f in c['franchises']}; txt = await pg.inner_text('#pc')
        ok(f'{eng}: pick history shows every trade step, the holder and its source', await pg.locator('#pc .pc-chain li:not(.end)').count() == len(PC[long]['steps']) and byR[PC[long]['holder']] in txt and 'Sleeper trade records' in txt and 'draft.html' in pg.url, txt[:200])
        ok(f'{eng}: pick history fits a 390px screen', await pg.evaluate("document.querySelector('#pc .pi-in').scrollWidth<=document.querySelector('#pc .pi-in').clientWidth+1"))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200); ok(f'{eng}: Escape closes pick history and returns focus to the pick', await pg.locator('#pc').count() == 0 and await pg.evaluate(f"document.activeElement.dataset.chain==='{long}'"))
    never = next((k for k in PC if not PC[k]['steps']), None)
    if never:
        await pg.goto(U + 'franchise.html?f=' + next(f['slug'] for f in c['franchises'] if f['roster_id'] == PC[never]['holder']), wait_until='load'); await pg.wait_for_selector(f'[data-chain="{never}"]', timeout=20000); await pg.locator(f'[data-chain="{never}"]').first.click(); await pg.wait_for_selector('#pc #pch')
        ok(f'{eng}: an untraded pick says so instead of showing an empty chain', 'never traded' in (await pg.inner_text('#pc')).lower()); await pg.keyboard.press('Escape')
    # ---- since your last visit (simulated earlier visit; nothing depends on the clock of a real visit) ----
    me0 = c['franchises'][0]; await pg.evaluate("localStorage.removeItem('nyc.seen')"); await pg.goto(U + 'index.html?f=' + me0['slug'], wait_until='load'); await pg.wait_for_selector('#mine .mine', timeout=20000); await pg.wait_for_timeout(400)
    ok(f'{eng}: a first visit shows no since-your-last-visit list', await pg.inner_html('#since') == '')
    seen = json.loads(await pg.evaluate("localStorage.getItem('nyc.seen')")); old = dict(seen['cur']); old['at'] -= 5 * 86400000; old['week'] -= 1
    await pg.evaluate("s=>localStorage.setItem('nyc.seen',s)", json.dumps({'prev': None, 'cur': old})); await pg.reload(wait_until='load'); await pg.wait_for_selector('#since .since', timeout=20000)
    res = next(r for r in me0['results'] if r['week'] == c['through_week']); txt = await pg.inner_text('#since')
    ok(f'{eng}: a return visit lists the week that finished, with that franchise\'s real result', f"Week {c['through_week']} is final" in txt and f"{res['pf']:.2f}" in txt and f"{res['pa']:.2f}" in txt and 'this device only' in txt, txt[:200])
    ok(f'{eng}: unchanged standings and odds are not reported as changes', 'moved from' not in txt and 'playoff chance went' not in txt, txt[:300])
    await pg.click('#sdis'); await pg.reload(wait_until='load'); await pg.wait_for_selector('#mine .mine'); await pg.wait_for_timeout(400)
    ok(f'{eng}: dismissing the list keeps it dismissed', await pg.inner_html('#since') == '')
    # ---- player inspector and search ----
    PL = json.load(open(ROOT + '/site/data/player_log.json')); fv = c['franchises'][0]; feat = fv['featured'][0]
    await pg.goto(U + 'franchise.html?f=' + fv['slug'], wait_until='load'); await pg.wait_for_selector('.pl[data-pid]', timeout=20000)
    card = pg.locator(f'.pl[data-pid="{feat["player_id"]}"]').first; await card.focus(); await pg.keyboard.press('Enter'); await pg.wait_for_selector('#pi #pin', timeout=10000)
    rec = PL['players'][str(feat['player_id'])]; want_rank = ' '.join(k + str(v) for k, v in (rec['rk'] or {}).items())
    ok(f'{eng}: a player card opens the inspector from the keyboard with that player', (await pg.inner_text('#pin')).strip().lower() == rec['n'].lower())
    ok(f'{eng}: inspector rank equals the rank snapshot and the card', (await pg.inner_text('.pi-rk')).strip() == want_rank and (not feat.get('rank') or feat['rank'] in want_rank), f"{await pg.inner_text('.pi-rk')!r} vs {want_rank!r} / card {feat.get('rank')}")
    ok(f'{eng}: inspector states its rank definition and data time', await pg.locator('.pi-what summary').count() == 1 and 'through week' in (await pg.inner_text('.pi-top')).lower() and 'built' in (await pg.inner_text('.pi-src')).lower())
    ok(f'{eng}: inspector is linkable (#player= in the address)', pg.url.endswith('#player=' + str(feat['player_id'])))
    ok(f'{eng}: inspector fits a 390px screen', await pg.evaluate("document.querySelector('.pi-in').scrollWidth<=document.querySelector('.pi-in').clientWidth+1"))
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(250)
    ok(f'{eng}: Escape closes the inspector, restores the address and returns focus to the card', await pg.locator('#pi').count() == 0 and '#player' not in pg.url and await pg.evaluate(f"document.activeElement.dataset.pid==='{feat['player_id']}'"))
    await card.click(); await pg.wait_for_selector('#pi #pin'); await pg.go_back(); await pg.wait_for_timeout(300)
    ok(f'{eng}: Back closes the inspector and stays on the page', await pg.locator('#pi').count() == 0 and 'franchise.html' in pg.url)
    await pg.goto(U + 'week.html#player=' + str(feat['player_id']), wait_until='load'); await pg.wait_for_selector('#pi #pin', timeout=10000)
    ok(f'{eng}: a shared player link opens the same player', (await pg.inner_text('#pin')).strip().lower() == rec['n'].lower()); await pg.keyboard.press('Escape')
    broke = []
    for page in ('', 'week.html', 'franchise.html?f=' + fv['slug'], 'playoffs.html', 'draft.html', 'rivalry.html', 'universe.html', 'timeline.html', 'archives.html'):
        await pg.goto(U + page + '#player=' + str(feat['player_id']), wait_until='load'); 
        try: await pg.wait_for_selector('#pi #pin', timeout=10000)
        except Exception: broke.append(page + ' (no panel)'); continue
        await pg.wait_for_timeout(600)
        if 'could not be loaded' in await pg.inner_text('body'): broke.append(page + ' (page failed behind the panel)')
        await pg.keyboard.press('Escape')
    ok(f'{eng}: a player link works on every page and the page behind it still loads', not broke, '; '.join(broke))
    old = next(((f, n) for f in c['franchises'] for n in (f.get('former_names') or [])), None)
    await pg.locator('[data-search]:visible').first.click(); await pg.wait_for_selector('#srq')
    if old:
        await pg.fill('#srq', old[1]); await pg.wait_for_timeout(250); txt = await pg.inner_text('#srr')
        ok(f'{eng}: search finds a franchise by a former name and says so', old[0]['team_name'].lower() in txt.lower() and 'former name' in txt, txt[:160])
    await pg.fill('#srq', rec['n'].split()[-1]); await pg.wait_for_timeout(250)
    ok(f'{eng}: search lists players under their own heading', 'PLAYERS' in (await pg.inner_text('#srr')).upper() and await pg.locator(f'#srr [data-open="{feat["player_id"]}"]').count() == 1)
    await pg.locator(f'#srr [data-open="{feat["player_id"]}"]').click(); await pg.wait_for_selector('#pi #pin')
    ok(f'{eng}: choosing a search result opens the inspector', (await pg.inner_text('#pin')).strip().lower() == rec['n'].lower()); await pg.keyboard.press('Escape')
    aw = next((w for w in sorted(wk.get('awards', {}), key=int) if int(w) < PL['through_week']), None)
    if aw:
        await pg.goto(U + f'week.html?w={aw}', wait_until='load'); await pg.wait_for_timeout(1500); chip = pg.locator(f'[data-pid][data-pweek="{aw}"]')
        if await chip.count():
            await chip.first.click(); await pg.wait_for_selector('#pi #pin')
            ok(f'{eng}: opened from a past week, the inspector separates that week from current information', await pg.locator('.pi-hist').count() == 1 and f'Week {aw}' in await pg.inner_text('.pi-hist')); await pg.keyboard.press('Escape')
    # ---- game-day scores: simulated Sleeper responses, so this does not depend on real games ----
    if g and c.get('week_in_progress'):
        # these checks compare the page with the built data, so the page's clock is held at build time (game states otherwise advance by the clock)
        import datetime; FREEZE = 'Date.now=()=>%d' % int(datetime.datetime.fromisoformat(c['generated_at'].replace('Z', '+00:00')).timestamp() * 1000)
        def body(bump):
            out = []
            for gm in pv['games']:
                for k, l in (('a', 'lineup_a'), ('b', 'lineup_b')):
                    ps = [x for x in gm[l] if not x.get('empty')]; pp = {x['player_id']: (x.get('live') or 0) for x in ps}
                    if gm is g and k == 'a' and ps: pp[ps[0]['player_id']] += bump
                    out.append({'roster_id': gm[k], 'points': round(sum(pp.values()), 2), 'starters': [x['player_id'] for x in ps], 'players_points': pp})
            return json.dumps(out)
        JS = "fetch('data/weekly.json').then(r=>r.json()).then(async w=>{const c=(await loadAll())[0];const f=(w)=>JSON.stringify(w.preview.games.map(g=>[g.live.map(x=>Math.round(x*100)/100),g.live_forecast&&[g.live_forecast.expected,g.live_forecast.win]]));const b=f(w);await overlayLive(c,w);return [b,f(w),w.preview.games[0].live[0]]})"
        for bump, label in ((0, 'same'), (7.5, 'more')):
            cx2 = await b.new_context(viewport={'width': 390, 'height': 844}); st = {'n': 0}; await cx2.add_init_script(FREEZE)
            async def h(route, request, bump=bump, st=st): st['n'] += 1; await route.fulfill(status=200, content_type='application/json', body=body(bump))
            await cx2.route('**/api.sleeper.app/**', h); p2 = await cx2.new_page(); await p2.goto(U + 'week.html', wait_until='load'); await p2.wait_for_selector('#livebar', timeout=20000)
            r = await p2.evaluate(JS)
            if not bump: ok(f'{eng}: with unchanged scores the browser reproduces the build exactly (scores, expectation, win chance)', r[0] == r[1], f'{r[0][:120]} vs {r[1][:120]}')
            else:
                ok(f'{eng}: new Sleeper scores replace built scores on the page', abs(r[2] - (g['live'][0] + bump)) < 0.02 and f"{g['live'][0] + bump:.2f}" in await p2.inner_text('body'), str(r[2]))
                ok(f'{eng}: the score bar names the source and time', 'Sleeper' in await p2.inner_text('#livebar'))
            await cx2.close()
        # ---- game-day view ----
        cx3 = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True); st3 = {'bump': 0}
        async def h3(route, request, st3=st3): await route.fulfill(status=200, content_type='application/json', body=body(st3['bump']))
        await cx3.add_init_script(FREEZE); await cx3.route('**/api.sleeper.app/**', h3); p3 = await cx3.new_page(); e3 = []; p3.on('pageerror', lambda e: e3.append(str(e)))
        await p3.goto(U + 'week.html#m0', wait_until='load'); await p3.wait_for_selector('#gd0 .gd-top', timeout=20000); await p3.wait_for_timeout(300)
        lf = g.get('live_forecast') or {}; exp = lf.get('expected') or g['projected']; num = lambda sel: p3.evaluate(f"parseFloat(document.querySelector('{sel}').firstChild.textContent)")
        ok(f'{eng}: game-day strip shows the same scored and expected totals as the data', abs(await num('#gd0 [data-v=sa]') - g['live'][0]) < .006 and abs(await num('#gd0 [data-v=sb]') - g['live'][1]) < .006 and abs(await num('#gd0 [data-v=ea]') - exp[0]) < .006 and abs(await num('#gd0 [data-v=eb]') - exp[1]) < .006)
        cntA = {s_: sum(1 for x in g['lineup_a'] if not x.get('empty') and x.get('game_state') == s_) for s_ in ('upcoming', 'live', 'final')}; remtxt = await p3.inner_text('#gd0 .gd-r.rem .a')
        ok(f'{eng}: players-remaining counts match the lineup states and show projected points, not just a count', (remtxt.startswith(str(cntA['upcoming']) + ' to play') and f"{cntA['final']} done" in remtxt and 'projected' in remtxt) if cntA['upcoming'] + cntA['live'] else 'done' in remtxt.lower(), remtxt)   # late in a week a side can have nobody left
        allDone = not any(x.get('game_state') in ('upcoming', 'live') for x in g['lineup_a'] + g['lineup_b'] if not x.get('empty'))
        ok(f'{eng}: expected final and win chance are labelled as estimates (while anyone is still to play)', allDone or 'estimate' in (await p3.inner_text('#gd0 .gd-top')).lower() and 'estimates' in (await p3.inner_text('#gd0 .gd-lead')).lower())
        await p3.locator('#gdt0-timeline').focus(); await p3.keyboard.press('ArrowRight'); await p3.wait_for_timeout(150)
        ok(f'{eng}: game-day tabs work from the keyboard', await p3.get_attribute('#gdt0-lineups', 'aria-selected') == 'true' and await p3.evaluate("document.activeElement.id") == 'gdt0-lineups')
        await p3.click('#gd0 [data-gdfs=final]'); await p3.wait_for_timeout(150); allfin = sum(1 for l in ('lineup_a', 'lineup_b') for x in g[l] if not x.get('empty') and x.get('game_state') == 'final')
        ok(f'{eng}: the lineup filter shows exactly the players in that state', await p3.locator('#gd0 .gd-l').count() == allfin)
        await p3.evaluate("window.__same=1;scrollTo(0,document.getElementById('gd0').getBoundingClientRect().top+scrollY+120)"); await p3.locator('#gd0 [data-gdfs=final]').focus(); y0 = await p3.evaluate("document.getElementById('gd0').getBoundingClientRect().top"); s0 = await p3.evaluate('scrollY'); f0 = await p3.evaluate('document.activeElement.getBoundingClientRect().top')
        st3['bump'] = 7.5; await p3.evaluate('window._liveCheck()'); await p3.wait_for_timeout(500); new = g['live'][0] + 7.5
        upd = await p3.evaluate("[window.__same, document.getElementById('gd0').getBoundingClientRect().top, document.activeElement.dataset.gdfs||document.activeElement.tagName, scrollY, document.activeElement.getBoundingClientRect().top]")   # what matters is that the game on screen stays put; the page may scroll to keep it there
        ok(f'{eng}: a score update arrives without reloading, scrolling or moving focus', upd[0] == 1 and (abs(upd[1] - y0) <= 1 or abs(upd[4] - f0) <= (60 if eng == 'webkit' else 1)) and upd[2] == 'final', f'same={upd[0]} game top {y0} to {upd[1]} control top {f0} to {upd[4]} (page scroll {s0} to {upd[3]}) focus={upd[2]}')   # the game box or the control in use must stay where it was. WebKit (measured December 5): the score header grows and a notice is inserted, the tabs are held in place and the control below moves 36px; that is accepted, a larger jump is not
        ok(f'{eng}: after an update the strip, the summary chip and the expected total agree', abs(await num('#gd0 [data-v=sa]') - new) < .006 and f'{new:.2f}' in await p3.inner_text('#mid0 .gc2-row.a .gc2-n') and abs(await num('#gd0 [data-v=ea]') - float((await p3.inner_text('#mid0 .ef i')))) < .006)
        ok(f'{eng}: a table being read is not re-sorted under the reader; an Update control is offered', await p3.locator('#gd0 .gd-pend [data-gdapply]').count() == 1)
        await p3.click('#gd0 [data-gdapply]'); st3['bump'] = 6.0; await p3.evaluate('window._liveCheck()'); await p3.wait_for_timeout(500); await p3.click('#gdt0-timeline'); await p3.wait_for_timeout(200); lg = await p3.inner_text('#gd0 .gd-log')
        ok(f'{eng}: the update log records changes in totals, and a drop is called a stat correction, not a play', '+7.50' in lg and '−1.50' in lg and 'stat correction' in lg and 'not plays' in await p3.inner_text('#gd0 .gd-body'), lg[:200])
        ok(f'{eng}: game-day opens on Timeline, with Lineups second and no Overview tab', [t.strip().lower() for t in await p3.locator('#gd0 [role=tab]').all_inner_texts()] == ['timeline', 'lineups'])
        try:
            await p3.click('#m0 [data-dlposter]'); await p3.wait_for_selector('dialog#lb[open] img', timeout=30000)
            async with p3.expect_download(timeout=30000) as d1: await p3.click('#lb a[download]')
            f1 = await (await d1.value).path()
            await p3.click('#lbx'); await p3.click('#m0 [data-dlrival]'); await p3.wait_for_selector('dialog#lb[open] img', timeout=30000)
            async with p3.expect_download(timeout=30000) as d2: await p3.click('#lb a[download]')
            f2 = await (await d2.value).path(); await p3.click('#lbx'); import struct
            dims = [struct.unpack('>II', open(f, 'rb').read(24)[16:24]) for f in (f1, f2)]
            ok(f'{eng}: the matchup image and the rivalry card both open full screen from inside a matchup and save as real PNGs', dims[0][0] >= 1080 and dims[1][0] == 1080 and dims[1][1] >= 1200, str(dims))
        except Exception as e: ok(f'{eng}: the matchup image and the rivalry card both open full screen from inside a matchup and save as real PNGs', False, str(e)[:160])
        wi = next((k for k, x in enumerate(g['timeline']['windows']) if x['state'] != 'upcoming' and (x['a']['players'] or x['b']['players'])), None)
        if wi is not None:
            await p3.locator(f'#gd0 [data-tw="{wi}"]').click(); await p3.wait_for_timeout(200); rows = await p3.locator('#gd0 .tlp .pr2 .pv').all_inner_texts()
            ok(f'{eng}: in a window that has started, every player shows points scored and the projection', bool(rows) and all('proj' in r and r.strip()[0].isdigit() for r in rows), str(rows[:3]))
        await p3.click('#gd0 [data-gdfollow]'); await p3.wait_for_timeout(200)
        ok(f'{eng}: Follow keeps the matchup at the top with the same score', await p3.locator('#fol a.fol').count() == 1 and f'{g["live"][0] + 6:.2f}' in await p3.inner_text('#fol'))
        ok(f'{eng}: game-day view fits a 390px screen with no page errors', await p3.evaluate('document.documentElement.scrollWidth<=innerWidth+1') and not e3, '; '.join(e3)[:200]); await cx3.close()
        await pg.goto(U + 'week.html', wait_until='load'); await pg.wait_for_selector('#livebar', timeout=20000)
        ok(f'{eng}: when Sleeper cannot be reached the page keeps the built scores and says so', 'unavailable' in await pg.inner_text('#livebar') and f"{g['live'][0]:.2f}" in await pg.inner_text('body'))
    # ---- Roster Map, Trade Trees and the directory ----
    import json as _json
    mk = _json.load(open('site/data/market.json'))
    pm = await cx.new_page(); em = []; pm.on('pageerror', lambda e: em.append(str(e)))
    # NFL Slate: every NFL game joined to the league's rosters
    NF = json.load(open(ROOT + '/site/data/nfl.json')); nw = str(NF['current_week']); ng = NF['weeks'][nw]['games']
    ok(f'{eng}: nfl.json holds the current week onward, every rostered player once, and each team plays or is on bye', NF['available'] and sorted(map(int, NF['weeks'])) [0] == NF['current_week'] and len(NF['players']) == sum(len(t['roster']) for t in json.load(open(ROOT + '/site/data/league.json'))['teams'].values()) and all(len({x for g in w['games'] for x in (g['home'], g['away'])} | set(w['byes'])) == 32 and not ({x for g in w['games'] for x in (g['home'], g['away'])} & set(w['byes'])) for w in NF['weeks'].values()))
    await pm.goto(U + 'nfl.html', wait_until='load'); await pm.wait_for_selector('.ng', timeout=20000)
    ok(f'{eng}: the NFL Slate lists every game of the week and fits the phone', await pm.locator('.ng').count() == len(ng) and await pm.evaluate('document.documentElement.scrollWidth') <= 391 and await pm.locator('#wks button').count() == len(NF['weeks']))
    g0 = max(ng, key=lambda g: sum(NF['players'][p]['st'] for t in (g['home'], g['away']) for p in NF['teams'].get(t, []))); want = sum(NF['players'][p]['st'] for t in (g0['home'], g0['away']) for p in NF['teams'].get(t, [])); allp = sum(len(NF['teams'].get(t, [])) for t in (g0['home'], g0['away']))
    await pm.locator(f".ng[data-g='{g0['away']}-{g0['home']}']").click(); await pm.wait_for_selector('.ngh', timeout=8000)
    ok(f'{eng}: a game shows its league starters, every rostered player once, and the franchise that holds each', await pm.evaluate("+document.querySelector('.ngh-s b').textContent") == want and await pm.evaluate("(()=>{const i=[...document.querySelectorAll('.nfb [data-pid]')].map(e=>e.dataset.pid);return new Set(i).size===i.length?i.length:-1})()") == allp and await pm.evaluate("[...document.querySelectorAll('.nfb-h')].every(a=>/franchise\\.html\\?f=/.test(a.getAttribute('href')))"), f'{want} starters, {allp} players')
    ok(f'{eng}: the game view names league matchups, fits the phone and carries no advice wording', (await pm.locator('.nd').count() >= 1 or not ((wk.get('preview') or {}).get('games'))) and await pm.evaluate('document.documentElement.scrollWidth') <= 391 and not await pm.evaluate("/\\b(start him|sit him|should start|must start|pick up|trade for|buy low|sell high)\\b/i.test(document.getElementById('nm').innerText)"))
    await pm.go_back(); await pm.wait_for_selector('.ng', timeout=8000)
    ok(f'{eng}: Back returns from a game to the slate', await pm.locator('.ng').count() == len(ng))
    await pm.goto(U + 'more.html', wait_until='load'); await pm.wait_for_selector('.dirl a', timeout=20000)
    ok(f'{eng}: the More page lists eight pages, numbered, and every link resolves', await pm.locator('.dirl a').count() == 8 and all([(await pm.request.get(U + h)).ok for h in await pm.evaluate("[...document.querySelectorAll('.dirl a')].map(a=>a.getAttribute('href'))")]))
    ok(f'{eng}: the tab bar is two rows of four at full label size, clear of the screen edges, ends in More and marks it', await pm.evaluate("(()=>{const t=[...document.querySelectorAll('.tabbar a')];return t.length===8&&t[7].textContent.trim()==='More'&&t[7].getAttribute('aria-current')==='page'&&t.every((x)=>x.scrollWidth<=x.clientWidth+1)&&new Set(t.map((x)=>Math.round(x.getBoundingClientRect().top))).size===2&&t.every((x)=>parseFloat(getComputedStyle(x).fontSize)>=15&&x.getBoundingClientRect().left>=10&&x.getBoundingClientRect().right<=innerWidth-10)})()"))
    await pm.goto(U + 'values.html?f=' + c['franchises'][0]['slug'], wait_until='load'); await pm.wait_for_selector('.vmap .vd', timeout=20000)
    r0 = str(c['franchises'][0]['roster_id']); t0 = mk['teams'][r0]
    ok(f'{eng}: Roster Map plots all twelve franchises and one dot per valued player', await pm.locator('.vmap .vd').count() == 12 and await pm.locator('#one .vmap > circle').count() == len([p for p in t0['roster'] if p['v'] is not None and p['age'] is not None]))
    ok(f'{eng}: Roster Map total matches the sum of its listed players and picks', abs(sum(p['v'] or 0 for p in t0['roster']) + sum(p['v'] or 0 for p in t0['picks']) - t0['total']) < 1 and f"{round(t0['total']):,}" in await pm.inner_text('#one'))
    ok(f'{eng}: Roster Map names its source and says it is not advice', 'DynastyProcess' in await pm.evaluate("document.querySelector('details.how').textContent") and 'not advice' in (await pm.evaluate("document.querySelector('details.how').textContent")).replace('Nothing on this page is advice', 'not advice'))
    await pm.goto(U + 'trades.html', wait_until='load'); await pm.wait_for_selector('details.trd', timeout=20000)
    n26 = len([t for t in mk['trades'] if t['y'] == c['season']])
    ok(f'{eng}: Trade Trees lists every trade of the season', await pm.locator('details.trd').count() == n26, str(n26))
    chain = next((t for t in mk['trades'] if any(a.get('via') for s_ in t['sides'].values() for a in s_)), None)
    if chain:
        await pm.goto(U + 'trades.html?y=' + str(chain['y']) + '#t' + chain['id'], wait_until='load'); await pm.wait_for_selector('#t' + chain['id'] + '[open]', timeout=20000)
        via = next(a['via'] for s_ in chain['sides'].values() for a in s_ if a.get('via'))
        await pm.click('#t' + chain['id'] + ' [data-go]'); await pm.wait_for_timeout(400)
        ok(f'{eng}: a piece that was traded on links to the trade that moved it, and opens it', await pm.evaluate("(id)=>{const e=document.getElementById('t'+id);return !!e&&e.open}", via))
    ok(f'{eng}: the new pages raise no page errors', not em, str(em)[:200]); await pm.close()
    # ---- one league table everywhere; scoreboard cards; unpriced players ----
    pu = await cx.new_page(); eu = []; pu.on('pageerror', lambda e: eu.append(str(e)))
    await pu.goto(U + 'index.html', wait_until='load'); await pu.wait_for_selector('#race .lt-r', timeout=20000)
    ok(f'{eng}: Pulse shows one standings table (twelve rows, a playoff line, odds) and one power-rankings table, both in the shared layout', await pu.locator('#race .lt-r').count() == 12 and await pu.locator('#race .lt-cut').count() == 1 and await pu.locator('#pwrsec .lt-r').count() == 12 and await pu.locator('.odds, ol.pr, #stand').count() == 0)
    ok(f'{eng}: league table rows line up: rank, crest, name and value share one centre line', await pu.evaluate("[...document.querySelectorAll('#race .lt-r>a')].every((a)=>{const c=[...a.children].map((e)=>{const r=e.getBoundingClientRect();return r.top+r.height/2});return Math.max(...c)-Math.min(...c)<=2})"))
    await pu.goto(U + 'week.html', wait_until='load'); await pu.wait_for_timeout(2500); has_games = await pu.locator('.mx .gc2-row').count() > 0   # after the season ends Matchups opens on the last recap and has no game cards
    if has_games:
        ok(f'{eng}: every matchup card has two team rows with a crest, a name and a score, and a status that says what the numbers are', await pu.evaluate("[...document.querySelectorAll('details.mx')].every((m)=>m.querySelectorAll('.gc2-row').length===2&&m.querySelectorAll('.gc2-row svg').length===2&&/Projected|Live|Final/.test(m.querySelector('.gc2-st').textContent))"))
        ok(f'{eng}: matchup card header is one line: tag and status share a centre line', await pu.evaluate("[...document.querySelectorAll('.gc2-top')].every((t)=>{const a=t.children[0].getBoundingClientRect(),b=t.children[1].getBoundingClientRect();return Math.abs((a.top+a.height/2)-(b.top+b.height/2))<=2&&a.height<24})"))
    else: print(f'  not run: {eng} matchup card checks (no games this week)')
    await pu.goto(U + 'week.html?w=' + str(c['through_week']), wait_until='load'); await pu.wait_for_selector('.resg', timeout=20000)
    ok(f'{eng}: the recap leads with results, uses the shared standings table, and shows three awards until asked', await pu.evaluate("(()=>{const r=document.querySelector('.resg'),a=document.getElementById('awl');return r.getBoundingClientRect().top<a.getBoundingClientRect().top&&document.querySelectorAll('.lt').length>=1&&[...a.children].filter((x)=>x.offsetHeight>0).length===3})()"))
    await pu.click('#awm'); ok(f'{eng}: "show all the awards" shows them all', await pu.evaluate("(()=>{const a=document.getElementById('awl');return [...a.children].every((x)=>x.offsetHeight>0)&&a.children.length>3})()"))
    unv = next((t for t in mk['trades'] if t['y'] == c['season'] and sum(t['unvalued'].values()) > 0), None)
    if unv:
        await pu.goto(U + 'trades.html#t' + unv['id'], wait_until='load'); await pu.wait_for_selector('#t' + unv['id'] + '[open]', timeout=20000); tx = await pu.inner_text('#t' + unv['id'])
        ok(f'{eng}: a trade with an unpriced player says "not valued", never zero, and is not compared', 'not valued' in tx and 'Not compared' in tx and await pu.locator('#t' + unv['id'] + ' .trd-b').count() == 0 and not await pu.evaluate("(id)=>[...document.querySelectorAll('#t'+id+' .trd-t b')].some((b)=>b.textContent.trim()==='0')", unv['id']), tx[:120])
    await pu.goto(U + 'universe.html', wait_until='load'); await pu.wait_for_selector('.side .lt-r', timeout=20000)
    ok(f'{eng}: the race page uses the shared standings table and has no second navigation row', await pu.locator('.side .lt-r').count() == 12 and await pu.locator('.subnav').count() == 0)
    ok(f'{eng}: unified pages raise no page errors', not eu, str(eu)[:200]); await pu.close()
    # ---- folding sections and the one-row picker, as a phone really shows them (no open-all switch) ----
    cf = await _nc(viewport={'width': 390, 'height': 844}); await cf.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]')); pf = await cf.new_page(); ef = []; pf.on('pageerror', lambda e: ef.append(str(e)))
    await pf.goto(U + 'index.html', wait_until='load'); await pf.wait_for_selector('.sx-h', timeout=20000); await pf.wait_for_timeout(600)
    fold = await pf.evaluate("['spot','awards','hl','films'].find((i)=>{const e=document.getElementById(i);return e&&e.querySelector('.sx-h')})")   # the first folded section this page has (the spotlight is not there once the season is over)
    ok(f'{eng}: on a phone, Pulse opens with its later sections folded to their headings', await pf.evaluate("['spot','awards','hl','films'].every((i)=>{const e=document.getElementById(i);if(!e||!e.querySelector('.sx-h'))return true;return e.classList.contains('sx-c')&&[...e.children].every((x)=>x.classList.contains('sx-h')||x.offsetHeight===0)})"))
    ok(f'{eng}: Pulse fits the phone width (no sideways scroll)', await pf.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), str(await pf.evaluate("document.documentElement.scrollWidth")))
    hgt = await pf.evaluate("document.documentElement.scrollHeight"); ok(f'{eng}: Pulse is under six phone screens long', hgt < 844 * 6, str(hgt))
    await pf.click(f'#{fold} .sx-h'); await pf.wait_for_timeout(200)
    ok(f'{eng}: tapping a folded heading opens the section in place and says so to assistive tech', await pf.evaluate("(()=>{const e=document.getElementById('" + fold + "');return !e.classList.contains('sx-c')&&e.querySelector('.sx-h').getAttribute('aria-expanded')==='true'&&[...e.children].some((x)=>!x.classList.contains('sx-h')&&x.offsetHeight>50)})()"))
    await pf.reload(wait_until='load'); await pf.wait_for_selector(f'#{fold} .sx-h', timeout=20000); await pf.wait_for_timeout(600)
    ok(f'{eng}: an opened section stays open for the visit', await pf.evaluate("!document.getElementById('" + fold + "').classList.contains('sx-c')"))
    await pf.goto(U + 'index.html#films', wait_until='load'); await pf.wait_for_selector('#films .sx-h', timeout=20000); await pf.wait_for_timeout(1200)
    ok(f'{eng}: a link to a folded section opens it', await pf.evaluate("!document.getElementById('films').classList.contains('sx-c')"))
    ok(f'{eng}: the franchise picker is one row until asked', await pf.evaluate("(()=>{const b=document.querySelector('#fbm .fb-cur'),p=document.querySelector('#fbm .pk');return b.offsetHeight>=44&&p.offsetHeight===0})()"))
    await pf.click('#fbm .fb-cur'); await pf.wait_for_timeout(150); ok(f'{eng}: tapping the picker row shows all twelve franchises', await pf.locator('#fbm .pk button[data-fid]:visible').count() >= 12)
    await pf.goto(U + 'lab.html', wait_until='load'); await pf.wait_for_selector('#chap select', timeout=30000); await pf.select_option('#chap select', 'bench'); await pf.wait_for_timeout(300)
    ok(f'{eng}: League Lab chapters are one control on a phone and it changes the chapter', await pf.evaluate("!document.getElementById('bench').hidden&&document.getElementById('prof').hidden&&document.querySelector('#chap select').offsetHeight>=44"))
    for pgn, mx in [('playoffs.html', 6 if POST else 5),   # in the postseason this page is the fan vote and the whole tower, one continuous drawing
                     ('franchise.html?f=' + c['franchises'][0]['slug'], 4), ('archives.html', 4), ('universe.html', 4), ('draft.html', 5), ('week.html', 4)]:
        await pf.goto(U + pgn, wait_until='load'); await pf.wait_for_timeout(3500); hh = await pf.evaluate("document.documentElement.scrollHeight"); ow = await pf.evaluate("document.documentElement.scrollWidth")
        ok(f'{eng}: {pgn.split("?")[0]} opens at {mx} phone screens or fewer and fits the width', hh <= 844 * mx + 200 and ow <= 391, f'{hh}px tall, {ow}px wide')
    ok(f'{eng}: folded pages raise no page errors', not ef, str(ef)[:200]); await cf.close()
    cw = await _nc(viewport={'width': 1440, 'height': 900}); await cw.route('**/api.sleeper.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]')); pw_ = await cw.new_page(); await pw_.goto(U + 'index.html', wait_until='load'); await pw_.wait_for_selector(f'#{fold} .sx-h', timeout=20000); await pw_.wait_for_timeout(600)
    if await pw_.locator('#spot .sx-h').count():
        ok(f'{eng}: a wide screen folds the same sections as a phone, with power rankings open beside the standings', await pw_.evaluate("document.querySelector('#" + fold + "').classList.contains('sx-c')&&!document.querySelector('#pwrsec').classList.contains('sx-c')&&!!document.querySelector('#spot .sx-h[role=button]')&&document.documentElement.scrollHeight<5200"))
    else: print(f'  not run: {eng} wide-screen fold check (the spotlight section is not on Pulse once the season is over)')
    await pw_.goto(U + 'franchise.html?f=' + c['franchises'][0]['slug'], wait_until='load'); await pw_.wait_for_selector('[data-sxk=roster] .vlist [role=listitem]', state='attached', timeout=20000)
    ok(f'{eng}: the franchise roster uses the shared player list, grouped, with every player', await pw_.evaluate("document.querySelectorAll('[data-sxk=roster] .vlist [role=listitem]').length") == len(json.load(open(ROOT + '/site/data/league.json'))['teams'][str(c['franchises'][0]['roster_id'])]['roster']) and await pw_.evaluate("document.querySelectorAll('[data-sxk=roster] .vl-g').length") >= 2)
    await pw_.goto(U + 'rivalry.html?a=' + c['franchises'][0]['slug'] + '&b=' + c['franchises'][1]['slug'], wait_until='load'); await pw_.wait_for_selector('.mts .mt', state='attached', timeout=20000)
    ok(f'{eng}: rivalry record games are tagged in the one meeting list, with no separate tables', await pw_.evaluate("document.querySelectorAll('.mts .mtg i').length>0&&!document.querySelector('[data-sxk=landmarks]')")); await cw.close()
    ok(f'{eng}: no page errors', not errs, '; '.join(errs)[:200]); await b.close()
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT)], cwd=ROOT + '/site', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); await asyncio.sleep(1.2)
    try:
        async with async_playwright() as p:
            if '--webkit-only' in sys.argv: await run(p, 'webkit')   # Safari's engine; fails loudly if it is not installed
            else:
                await run(p, 'chromium')
                if '--webkit' in sys.argv:
                    try: await run(p, 'webkit')
                    except Exception as e: print('WebKit not available here:', str(e).splitlines()[0][:120])
    finally: srv.terminate()
    print(f'{len(fails)} failed'); sys.exit(1 if fails else 0)
asyncio.run(main())
