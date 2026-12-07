# Headless E2E: serves dist-test (built with --mode test so ?result=N works), plays real rounds
# through the UI at three viewports, checks balance math and ball pocket, and saves screenshots.
import asyncio, sys, threading, functools, http.server, socketserver, os, json
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', os.environ.get('DIST', 'dist-test'))
PORT = int(os.environ.get('PORT', '8791'))
OUT = os.path.join(HERE, '..', 'shots')
os.makedirs(OUT, exist_ok=True)

def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    h.log_message = lambda *a: None
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(('127.0.0.1', PORT), h) as s: s.serve_forever()
threading.Thread(target=serve, daemon=True).start()

VIEWS = [('d1280', 1280, 800, 1, False), ('m390', 390, 844, 2, True), ('se375', 375, 548, 2, True), ('land844', 844, 390, 2, True)]
CHIP = 100
# bet id -> return when result is 17 (stake 100 each)
BETS17 = {
    'n:17': 3600, 'sp:17-20': 1800, 'c:17-18-20-21': 900, 'st:16-17-18': 1200,
    'sl:13-14-15-16-17-18': 600, 'd:2': 300, 'col:2': 300, 'black': 200, 'red': 0, 'sp:0-3': 0, 'c:0-1-2-3': 0,
}
def rc_compact(v):
    # mirror of formatRCCompact: one decimal, truncated
    units = [(10**12, 'T'), (10**9, 'B'), (10**6, 'M'), (10**3, 'K')]
    for u, sfx in units:
        if v >= u:
            t = v * 10 // u
            return f'{t // 10:,}' + (f'.{t % 10}' if t % 10 else '') + sfx
    return str(v)

fails = []
def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond: fails.append(msg)

async def state(pg): return await pg.evaluate('window.__RR.state()')

async def wait_round(pg, timeout=20000):
    await pg.wait_for_function('!window.__RR.isSpinning() && window.__RR.state().phase === "idle"', timeout=timeout)

async def tap(pg, sel, mob):
    loc = pg.locator(sel).first
    await loc.scroll_into_view_if_needed()
    if mob: await loc.tap()
    else: await loc.click()

async def run_view(b, name, w, h, dpr, mob):
    print(f'== {name} {w}x{h}'); import time; T0 = time.time()
    ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, is_mobile=mob, has_touch=mob)
    pg = await ctx.new_page(); errs = []
    pg.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
    await pg.goto(f'http://127.0.0.1:{PORT}/index.html')
    await pg.evaluate('localStorage.clear()')
    if mob:  # fast spin on phones to keep the run short; desktop exercises the normal-length spin
        await pg.evaluate('''localStorage.setItem("royale-roulette:settings:v1", JSON.stringify({fastSpin: true}))''')
    await pg.goto(f'http://127.0.0.1:{PORT}/index.html?result=17,0,26,5,9')
    await pg.wait_for_function('window.__RR !== undefined', timeout=30000)
    await pg.wait_for_timeout(600)
    # no page scroll
    sc = await pg.evaluate('({sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})')
    check(sc['sh'] <= sc['ch'] and sc['sw'] <= sc['cw'], f'no page overflow {sc}')
    # everything important visible inside the viewport
    for sel in ['[data-testid=play]', '[data-testid=balance]', '[data-bet="n:0"]', '[data-bet="high"]', '[data-testid=undo]', '[data-testid=clear]', '.wheel-canvas']:
        bb = await pg.locator(sel).first.bounding_box()
        inside = bb is not None and bb['x'] >= -1 and bb['y'] >= -1 and bb['x'] + bb['width'] <= w + 1 and bb['y'] + bb['height'] <= h + 1
        check(inside, f'{sel} inside viewport {bb and {k: round(v) for k, v in bb.items()}}')
    await pg.screenshot(path=f'{OUT}/{name}_1_idle.png')
    s0 = await state(pg)
    start = s0['balance']
    check(start == 1_000_000, f'starting balance {start}')
    await tap(pg, f'[data-chip="{CHIP}"]', mob)
    stacked = await pg.locator('.app.mobile').count() == 1  # phone portrait layout (dock + collapsible controls)
    if mob:
        await tap(pg, '[data-testid=zoom-in]', mob)  # 1.5x zoom for accurate inside bets
        await pg.wait_for_timeout(300)
    for bid in BETS17:
        await tap(pg, f'[data-bet="{bid}"]', mob)
    await pg.wait_for_timeout(350)
    st = await state(pg)
    check(st['table'] == {k: CHIP for k in BETS17}, f'table has exactly the 11 bets placed by tapping hit zones: {sorted(st["table"])}')
    stake = CHIP * len(BETS17)
    check(st['total'] == stake, f'table total {st["total"]} == {stake}')
    await pg.screenshot(path=f'{OUT}/{name}_2_bets.png')
    # undo / half / double / clear via UI
    await tap(pg, '[data-bet="n:5"]', mob)
    check((await state(pg))['total'] == stake + CHIP, 'extra chip placed')
    await tap(pg, '[data-testid=undo]', mob)
    check((await state(pg))['total'] == stake, 'undo removed it')
    if stacked:
        await tap(pg, '[data-testid=controls-toggle]', mob)
    await tap(pg, '[aria-label="Double bet"]', mob)
    check((await state(pg))['total'] == stake * 2, '2x doubled the pattern')
    await tap(pg, '[aria-label="Half bet"]', mob)
    check((await state(pg))['total'] == stake, '1/2 halved it back')
    if mob:
        await pg.screenshot(path=f'{OUT}/{name}_3_controls_open.png')
        if stacked: await tap(pg, '[data-testid=controls-toggle]', mob)
        await tap(pg, '[aria-label="Zoom out"]', mob)
    sc = await pg.evaluate('[document.scrollingElement.scrollTop, document.querySelector(".app").scrollTop, document.querySelector(".app").scrollLeft]')
    check(sc == [0, 0, 0], f'page/app never scrolled {sc}')
    # spin 1 -> 17
    await tap(pg, '[data-testid=play]', mob)
    await pg.wait_for_timeout(1300 if mob else 1800)
    mid = await state(pg)
    check(mid['phase'] == 'spinning' and mid['balance'] == start - stake, f'stake taken during spin: {mid["balance"]}')
    await pg.screenshot(path=f'{OUT}/{name}_4_spinning.png')
    await wait_round(pg)
    await pg.wait_for_timeout(200)
    st = await state(pg)
    ret = sum(BETS17.values())
    check(st['last']['result'] == 17, f'result 17 ({st["last"]["result"]})')
    check(st['last']['totalReturn'] == ret, f'return {st["last"]["totalReturn"]} == {ret}')
    check(st['balance'] == start - stake + ret, f'balance {st["balance"]} == {start - stake + ret}')
    ball = await pg.evaluate('window.__RR.ballNumber()')
    check(ball == 17, f'ball sits in pocket {ball}')
    await pg.wait_for_timeout(1000)  # count-up finished
    # Royale Coins: the header shows the compact amount; the exact balance is in data-value and in the tap/hover bubble.
    exp_bal = start - stake + ret
    shown = await pg.locator('[data-testid=balance] .rc-num').inner_text()
    exact_attr = await pg.get_attribute('[data-testid=balance]', 'data-value')
    tip = await pg.locator('[data-testid=balance-exact]').text_content()
    check(shown == rc_compact(exp_bal) and exact_attr == str(exp_bal) and tip.strip() == f'{exp_bal:,} RC', f'balance display {shown} (exact {exact_attr}, bubble {tip!r})')
    box = await pg.locator('[data-testid=result-box]').inner_text()
    check(box.strip() == '17', f'result box shows {box}')
    await pg.screenshot(path=f'{OUT}/{name}_5_win17.png')
    # spin 2 -> 0 : every outside bet loses; sp:0-3 (17:1) and c:0-1-2-3 (8:1) win
    b1 = st['balance']
    await tap(pg, '[data-testid=play]', mob)
    await wait_round(pg)
    st = await state(pg)
    exp0 = 1800 + 900
    check(st['last']['result'] == 0 and st['last']['totalReturn'] == exp0, f'zero: return {st["last"]["totalReturn"]} == {exp0}')
    check(st['balance'] == b1 - stake + exp0, f'balance after zero {st["balance"]}')
    check(await pg.evaluate('window.__RR.ballNumber()') == 0, 'ball in 0 pocket')
    await pg.screenshot(path=f'{OUT}/{name}_6_zero.png')
    # clear, then Rebet & Spin -> 26
    await tap(pg, '[data-testid=clear]', mob)
    check((await state(pg))['total'] == 0, 'clear emptied the table')
    if stacked: await tap(pg, '[data-testid=controls-toggle]', mob)
    b2 = (await state(pg))['balance']
    await tap(pg, '[data-testid=rebet-spin]', mob)
    await pg.wait_for_timeout(300)
    check((await state(pg))['phase'] == 'spinning', 'rebet & spin started a round')
    await wait_round(pg)
    st = await state(pg)
    # 26: black, even, high, d:3, col:2 (26%3=2) -> black 200 + col:2 300 = 500
    check(st['last']['result'] == 26 and st['last']['totalReturn'] == 500, f'26: return {st["last"]["totalReturn"]} == 500')
    check(st['balance'] == b2 - stake + 500, f'balance after 26 {st["balance"]}')
    check(await pg.evaluate('window.__RR.ballNumber()') == 26, 'ball in 26 pocket')
    if stacked: await tap(pg, '[data-testid=controls-toggle]', mob)
    await pg.screenshot(path=f'{OUT}/{name}_7_rebet26.png')
    # stats panel
    await tap(pg, '[data-testid=open-stats]', mob)
    await pg.wait_for_timeout(300)
    await pg.screenshot(path=f'{OUT}/{name}_8_stats.png')
    txt = await pg.locator('[data-testid=stats-panel]').inner_text()
    check("Past results don't predict future spins." in txt, 'stats note present')
    await pg.keyboard.press('Escape')
    await pg.wait_for_timeout(150)
    check(await pg.locator('[data-testid=stats-panel]').count() == 0, 'Escape closes the stats panel')
    # reload persists balance + history
    bal = (await state(pg))['balance']
    await pg.reload(); await pg.wait_for_function('window.__RR !== undefined'); await pg.wait_for_timeout(300)
    st = await state(pg)
    check(st['balance'] == bal and st['history'][:3] == [26, 0, 17], f'persisted after reload {st["balance"]} {st["history"][:3]}')
    if name == 'd1280':
        # Auto: 3 rounds on fast spin. The forced cycle restarts on reload, so results are 17, 0, 26
        await pg.locator('.side-foot input[type=checkbox]').check()  # fast spin
        await tap(pg, '[data-testid=mode-auto]', mob)
        await pg.locator('[data-testid=auto-rounds]').fill('3')
        b3 = st['balance']
        await tap(pg, '[data-testid=play]', mob)
        await pg.wait_for_timeout(400)
        a = await state(pg)
        check(a['auto']['active'], 'auto started')
        # try to start a second round while one is running: must be refused
        r = await pg.evaluate('window.__RR.engine.startRound()')
        check(r == {'ok': False, 'reason': 'busy'}, f'second simultaneous round refused {r}')
        await pg.screenshot(path=f'{OUT}/{name}_9_auto.png')
        await pg.wait_for_function('!window.__RR.state().auto.active && window.__RR.state().phase === "idle"', timeout=30000)
        a = await state(pg)
        check(a['auto']['played'] == 3 and a['auto']['lastStop'] == 'rounds', f'auto stopped after 3 rounds {a["auto"]}')
        check(a['history'][:3] == [26, 0, 17], f'auto results {a["history"][:3]}')
        exp = b3 - 3 * stake + 8900 + 2700 + 500
        check(a['balance'] == exp, f'auto balance {a["balance"]} == {exp}')
        await pg.wait_for_timeout(1200)
        await pg.screenshot(path=f'{OUT}/{name}_10_auto_done.png')
        # insufficient funds: big chip bet beyond balance refused
        await tap(pg, '[data-testid=mode-manual]', mob)
        await tap(pg, '[data-testid=clear]', mob)
        await tap(pg, '[data-chip="1000000000"]', mob)
        await tap(pg, '[data-bet="red"]', mob)
        check((await state(pg))['total'] == 0, 'bet above balance refused')
        await pg.wait_for_timeout(200)
        await pg.screenshot(path=f'{OUT}/{name}_11_insufficient.png')
    print('  time', round(time.time() - T0, 1), 's')
    real = [e for e in errs if 'AudioContext' not in e]
    check(not real, f'console errors: {real}')
    await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'])
        only = sys.argv[1:] 
        for v in VIEWS:
            if only and v[0] not in only: continue
            try:
                await run_view(b, *v)
            except Exception as e:
                fails.append(f'{v[0]} crashed: {e}'); print('  CRASH', e)
        await b.close()
    print('\nFAILURES:' if fails else '\nALL PASSED', *fails, sep='\n  ')
asyncio.run(main())
