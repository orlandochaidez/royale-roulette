# E2E for the ½× / 2× bet buttons and the Skip spin toggle.
# Local: serves dist-test (?result=N works). Live: URL=https://.../arcade/royale-roulette/ (no forced results; reads the
# decided result from the game's own state). Screenshots go to OUT (default ../shots/scale).
import asyncio, os, sys, time, threading, functools, http.server, socketserver
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
URL = os.environ.get('URL')
ROOT = os.path.join(HERE, '..', os.environ.get('DIST', 'dist-test'))
PORT = int(os.environ.get('PORT', '8793'))
OUT = os.environ.get('OUT', os.path.join(HERE, '..', 'shots', 'scale'))
os.makedirs(OUT, exist_ok=True)
if not URL:
    def serve():
        h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
        h.log_message = lambda *a: None
        socketserver.TCPServer.allow_reuse_address = True
        with socketserver.TCPServer(('127.0.0.1', PORT), h) as s: s.serve_forever()
    threading.Thread(target=serve, daemon=True).start()
    URL = f'http://127.0.0.1:{PORT}/index.html'
SKEY = os.environ.get('SKEY', 'royale-roulette:settings:v1')
SAVE = 'royale-roulette:save:v1'
fails = []
def check(c, m):
    print(('  ok   ' if c else '  FAIL ') + m, flush=True)
    if not c: fails.append(m)

async def st(pg): return await pg.evaluate('window.__RR.state()')
async def tap(pg, sel, mob):
    loc = pg.locator(sel).first
    await loc.scroll_into_view_if_needed()
    await (loc.tap() if mob else loc.click())

async def run(b, name, w, h, mob):
    print(f'== {name} {w}x{h}', flush=True)
    ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if mob else 1, is_mobile=mob, has_touch=mob)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL)
    await pg.evaluate('localStorage.clear()')
    if os.environ.get('URL'):
        await pg.reload()
    else:
        await pg.goto(URL + '?result=17,0,5')
    await pg.wait_for_function('window.__RR !== undefined', timeout=30000)
    await pg.wait_for_timeout(500)
    sc = await pg.evaluate('({sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})')
    check(sc['sh'] <= sc['ch'] and sc['sw'] <= sc['cw'], f'no page overflow {sc}')
    for sel in ['[data-testid=bet-half]', '[data-testid=bet-double]', '[data-testid=skip-spin]', '[data-testid=undo]', '[data-testid=clear]', '[data-testid=play]']:
        bb = await pg.locator(sel).first.bounding_box()
        ok = bb is not None and bb['x'] >= -1 and bb['y'] >= -1 and bb['x'] + bb['width'] <= w + 1 and bb['y'] + bb['height'] <= h + 1
        check(ok, f'{sel} inside viewport {bb and {k: round(v) for k, v in bb.items()}}')
        if mob and (sel.startswith('[data-testid=bet-') or sel == '[data-testid=skip-spin]'):
            check(bb and bb['height'] >= 30 and bb['width'] >= 40, f'{sel} touch size {bb and (round(bb["width"]), round(bb["height"]))}')
    check(await pg.locator('[data-testid=bet-double]').is_disabled() and await pg.locator('[data-testid=bet-half]').is_disabled(), 'scale buttons disabled on an empty table with no last round')
    s0 = await st(pg); start = s0['balance']; mn = s0['limits']['minBet']
    chip = (await pg.locator('.chip-btn.sel').first.get_attribute('data-chip'))
    chip = int(chip)
    await tap(pg, '[data-bet="red"]', mob)
    await tap(pg, '[data-bet="d:2"]', mob)
    await tap(pg, '[data-bet="d:2"]', mob)
    s = await st(pg)
    check(s['table'] == {'red': chip, 'd:2': 2 * chip}, f'placed {s["table"]}')
    await pg.screenshot(path=f'{OUT}/{name}_1_bets.png')
    await tap(pg, '[data-testid=bet-double]', mob)
    s = await st(pg)
    check(s['table'] == {'red': 2 * chip, 'd:2': 4 * chip}, f'2x doubled every bet {s["table"]}')
    await pg.screenshot(path=f'{OUT}/{name}_2_doubled.png')
    await tap(pg, '[data-testid=undo]', mob)
    s = await st(pg)
    check(s['table'] == {'red': chip, 'd:2': 2 * chip}, f'one undo reverts the whole 2x {s["table"]}')
    await tap(pg, '[data-testid=bet-half]', mob)
    s = await st(pg)
    exp = {k: v for k, v in {'red': chip // 2, 'd:2': chip}.items() if v >= mn}
    check(s['table'] == exp, f'1/2 halved (drops below-min) {s["table"]} == {exp}')
    await tap(pg, '[data-testid=undo]', mob)
    # double until the balance blocks it: table never exceeds balance, no partial change
    for _ in range(60):
        before = (await st(pg))['table']
        await tap(pg, '[data-testid=bet-double]', mob)
        after = (await st(pg))['table']
        if after == before: break
    s = await st(pg)
    check(s['total'] <= s['balance'], f'2x never exceeds the balance (total {s["total"]} <= {s["balance"]})')
    check(all(v == s['table']['red'] * 2 for k, v in s['table'].items() if k == 'd:2'), 'blocked 2x left the pattern intact')
    toast = await pg.locator('.toast').count()
    check(toast == 1, 'blocked 2x shows a message' + (' : ' + await pg.locator('.toast').inner_text() if toast else ''))
    await pg.screenshot(path=f'{OUT}/{name}_3_blocked.png')
    await tap(pg, '[data-testid=clear]', mob)
    await tap(pg, '[data-bet="red"]', mob)
    # Skip spin on
    await tap(pg, '[data-testid=skip-spin]', mob)
    await pg.wait_for_timeout(150)
    check((await st(pg))['skipSpin'] is True, 'skip spin on')
    check(await pg.evaluate(f'JSON.parse(localStorage.getItem("{SKEY}")).skipSpin') is True, 'skip spin saved in localStorage')
    await pg.screenshot(path=f'{OUT}/{name}_4_skip_on.png')
    b0 = (await st(pg))['balance']
    t0 = time.time()
    await tap(pg, '[data-testid=play]', mob)
    await pg.wait_for_function('window.__RR.state().phase === "idle" && !window.__RR.isSpinning() && window.__RR.state().last', timeout=5000)
    dt = time.time() - t0
    s = await st(pg)
    r = s['last']['result']
    check(dt < 1.5, f'skip spin resolves instantly ({dt:.2f}s)')
    exp_ret = 2 * chip if r in (1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36) else 0
    check(s['last']['totalReturn'] == exp_ret and s['balance'] == b0 - chip + exp_ret, f'settled once: result {r}, return {s["last"]["totalReturn"]}, balance {b0} -> {s["balance"]}')
    check(await pg.evaluate('window.__RR.ballNumber()') == r, 'ball shown in the result pocket')
    box = (await pg.locator('[data-testid=result-box]').inner_text()).strip()
    check(box == str(r), f'result box shows {box}')
    await pg.wait_for_timeout(300)
    await pg.screenshot(path=f'{OUT}/{name}_5_skip_result.png')
    await pg.wait_for_timeout(1200)
    bal_after = (await st(pg))['balance']
    check(bal_after == s['balance'], 'balance stays settled (no second payout)')
    # empty table -> 2x uses last round
    await tap(pg, '[data-testid=clear]', mob)
    check(not await pg.locator('[data-testid=bet-double]').is_disabled(), '2x enabled on empty table after a round')
    await tap(pg, '[data-testid=bet-double]', mob)
    check((await st(pg))['table'] == {'red': 2 * chip}, f'2x on empty table doubles last round {(await st(pg))["table"]}')
    # reload: skip stays on
    await pg.reload()
    await pg.wait_for_function('window.__RR !== undefined', timeout=30000)
    await pg.wait_for_timeout(400)
    s = await st(pg)
    check(s['skipSpin'] is True, 'skip spin survives reload')
    pressed = await pg.locator('[data-testid=skip-spin]').first.evaluate('e => e.getAttribute("aria-pressed") ?? String(e.checked)')
    check(pressed == 'true', f'toggle shows on after reload ({pressed})')
    check(s['balance'] == bal_after, f'balance survives reload {s["balance"]}')
    await pg.screenshot(path=f'{OUT}/{name}_6_reloaded.png')
    # turn it back off and confirm the wheel animates again (spinning visible)
    await tap(pg, '[data-testid=skip-spin]', mob)
    if s['total'] == 0: await tap(pg, '[data-bet="red"]', mob)
    await tap(pg, '[data-testid=play]', mob)
    await pg.wait_for_timeout(400)
    check(await pg.evaluate('window.__RR.isSpinning()'), 'skip off: wheel animates again')
    await pg.wait_for_function('window.__RR.state().phase === "idle" && !window.__RR.isSpinning()', timeout=20000)
    check(not errs, f'no page errors {errs[:3]}')
    await ctx.close()

async def main():
    async with async_playwright() as p:
        kw = {}
        px = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
        if px and URL.startswith('https://'):
            from urllib.parse import urlparse
            u = urlparse(px)
            kw['proxy'] = {'server': f'{u.scheme}://{u.hostname}:{u.port}', 'username': u.username or '', 'password': u.password or ''}
        b = await p.chromium.launch(**kw)
        await run(b, 'desk', 1280, 800, False)
        await run(b, 'm390', 390, 844, True)
        await b.close()
    print('FAILS:', len(fails)); [print(' -', f) for f in fails]
    sys.exit(1 if fails else 0)
asyncio.run(main())
