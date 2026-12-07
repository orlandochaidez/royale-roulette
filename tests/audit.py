# Deeper headless audit of the test build (dist-test): every hit zone, full-table payouts against an
# independent Python payout model, rapid-click / double-settle guards, refill, settings panel, reduced
# motion, tab-hidden auto stop, audio unlock, big-win FX, refresh mid-round, frame times, Android sizes,
# pinch zoom. Usage: python3 tests/audit.py [desk|a360|a412]
import asyncio, sys, threading, functools, http.server, socketserver, os, json, time, statistics
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', 'dist-test')
PORT = int(os.environ.get('PORT', '8821'))
OUT = os.path.join(HERE, '..', 'shots')
os.makedirs(OUT, exist_ok=True)

def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(('127.0.0.1', PORT), h) as s: s.serve_forever()
threading.Thread(target=serve, daemon=True).start()

RED = {1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36}
def covers(bid, r):
    """Independent model of which numbers each bet id covers, and its payout."""
    if ':' in bid and bid.split(':')[0] in ('n', 'sp', 'st', 'c', 'sl'):
        k, nums = bid.split(':'); nums = [int(x) for x in nums.split('-')]
        pay = {'n': 35, 'sp': 17, 'st': 11, 'c': 8, 'sl': 5}[k]
        assert len(nums) == {'n': 1, 'sp': 2, 'st': 3, 'c': 4, 'sl': 6}[k], bid
        return r in nums, pay
    if bid.startswith('d:'):
        d = int(bid[2:]); return 1 <= r <= 36 and (r - 1) // 12 + 1 == d, 2
    if bid.startswith('col:'):
        c = int(bid[4:]); return 1 <= r <= 36 and ((r - 1) % 3) + 1 == c, 2
    f = {'red': lambda n: n in RED, 'black': lambda n: n not in RED, 'odd': lambda n: n % 2 == 1, 'even': lambda n: n % 2 == 0,
         'low': lambda n: n <= 18, 'high': lambda n: n >= 19}[bid]
    return 1 <= r <= 36 and f(r), 1

fails = []
def check(c, m):
    print(('  ok   ' if c else '  FAIL ') + m)
    if not c: fails.append(m)

INIT = '''
window.__ac = [];
const _AC = window.AudioContext;
if (_AC) window.AudioContext = class extends _AC { constructor(...a){ super(...a); window.__ac.push(this); } };
'''

async def st(pg): return await pg.evaluate('window.__RR.state()')
async def idle(pg, t=30000): await pg.wait_for_function('!window.__RR.isSpinning() && window.__RR.state().phase==="idle"', timeout=t)

async def open_page(b, w, h, mob, query, settings):
    ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if mob else 1, is_mobile=mob, has_touch=mob)
    await ctx.add_init_script(INIT)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    await pg.goto(f'http://127.0.0.1:{PORT}/index.html')
    await pg.evaluate(f'localStorage.clear(); localStorage.setItem("royale-roulette:settings:v1", JSON.stringify({json.dumps(settings)}))')
    await pg.goto(f'http://127.0.0.1:{PORT}/index.html{query}')
    await pg.wait_for_function('window.__RR !== undefined')
    await pg.wait_for_timeout(400)
    return ctx, pg, errs

async def desk(b):
    print('== desktop audit 1280x800')
    ctx, pg, errs = await open_page(b, 1280, 800, False, '?result=17,0,26,1,36,17,5,9,13,22', {'fastSpin': True, 'chip': 1})
    # 1. every hit zone is reachable by a real pointer click and maps to a distinct bet
    ids = await pg.evaluate('[...document.querySelectorAll("[data-bet]")].map(e=>e.dataset.bet)')
    check(len(ids) == 157 and len(set(ids)) == 157, f'157 distinct hit zones ({len(ids)}, {len(set(ids))} distinct)')
    await pg.locator('[data-chip="1"]').click()
    bad = []
    for bid in ids:
        try: await pg.locator(f'[data-bet="{bid}"]').first.click(timeout=6000)
        except Exception as e:
            msg = [l for l in str(e).splitlines() if 'intercepts' in l or 'not stable' in l or 'visible' in l][-1:]
            print('  info retry', bid, msg)
            try: await pg.locator(f'[data-bet="{bid}"]').first.click(timeout=6000)
            except Exception: bad.append(bid)
    s = await st(pg)
    check(not bad, f'every zone clickable without being covered {bad[:8]}')
    check(sorted(s['table']) == sorted(ids) and all(v == 1 for v in s['table'].values()), f'table holds all {len(s["table"])} bets, 1 credit each')
    # 2. full-table payouts against the independent model, for 3 forced results (17, 0, 26)
    for r in (17, 0, 26):
        b0 = (await st(pg))['balance']
        await pg.locator('[data-testid=play]').click()
        await idle(pg)
        s = await st(pg)
        exp = sum((1 + p) for bid in ids for (win, p) in [covers(bid, r)] if win)
        check(s['last']['result'] == r and s['last']['totalReturn'] == exp, f'full table on {r}: return {s["last"]["totalReturn"]} == model {exp}')
        check(s['balance'] == b0 - 157 + exp, f'balance debit/credit on {r}')
        check(await pg.evaluate('window.__RR.ballNumber()') == r, f'ball in pocket {r}')
        check(s['table'] == {k: 1 for k in ids}, 'bets stay on the table after the round')
    # 3. rapid clicking: 12 clicks + 6 Space presses -> exactly one round, one debit, one payout
    await pg.locator('[data-testid=clear]').click()
    await pg.locator('[data-chip="100"]').click()
    await pg.locator('[data-bet="red"]').click()
    s0 = await st(pg); n0 = len(s0['history'])
    await pg.evaluate('for (let i=0;i<12;i++) document.querySelector("[data-testid=play]").click()')
    for _ in range(6): await pg.keyboard.press('Space')
    await idle(pg)
    await pg.wait_for_timeout(500)
    s = await st(pg)
    check(len(s['history']) == n0 + 1, f'rapid clicks ran exactly one round ({len(s["history"]) - n0})')
    check(s['balance'] == s0['balance'] - 100 + s['last']['totalReturn'], f'one debit + one payout ({s["last"]["result"]} -> {s["last"]["totalReturn"]})')
    # 4. double payout: finishRound after settlement is a no-op
    again = await pg.evaluate('window.__RR.engine.finishRound()')
    check(again is None and (await st(pg))['balance'] == s['balance'], 'second finishRound pays nothing')
    # 5. big win FX: 1000 on straight 36 (forced next is 36) -> 36x
    await pg.locator('[data-testid=clear]').click()
    await pg.locator('[data-chip="1000"]').click()
    await pg.locator('[data-bet="n:36"]').click()
    await pg.locator('[data-testid=play]').click()
    await pg.wait_for_selector('.win-pop.big', timeout=20000)
    shake = await pg.locator('.app.shake').count()
    fxpix = await pg.evaluate('''(()=>{const cs=[...document.querySelectorAll("canvas")].filter(c=>!c.classList.contains("wheel-canvas"));
        for (const c of cs){const g=c.getContext("2d"); if(!g||!c.width) continue; const d=g.getImageData(0,0,c.width,c.height).data; let n=0; for(let i=3;i<d.length;i+=16) if(d[i]) n++; if(n) return n;} return 0})()''')
    check(shake == 1 and fxpix > 0, f'big win shows BIG WIN pop, shake and chip particles (pixels {fxpix})')
    await pg.screenshot(path=f'{OUT}/audit_bigwin.png')
    await idle(pg)
    # 6. audio unlock after a gesture
    ac = await pg.evaluate('window.__ac.map(a=>a.state)')
    check(len(ac) == 1 and ac[0] == 'running', f'one AudioContext, running after first click {ac}')
    # 7. refresh mid-round: settles exactly once on reload with the decided result
    await pg.locator('[data-testid=clear]').click()
    await pg.locator('[data-bet="black"]').click()
    s0 = await st(pg)
    await pg.locator('[data-testid=play]').click()
    await pg.wait_for_timeout(250)
    mid = await st(pg)
    saved = await pg.evaluate('JSON.parse(localStorage.getItem("royale-roulette:save:v1")).pending')
    check(mid['phase'] == 'spinning' and saved and saved['stake'] == 1000, f'pending round persisted before the result shows {saved}')
    await pg.reload(); await pg.wait_for_function('window.__RR !== undefined'); await pg.wait_for_timeout(400)
    s = await st(pg)
    win = saved['result'] != 0 and saved['result'] not in RED
    check(s['phase'] == 'idle' and len(s['history']) == len(s0['history']) + 1 and s['history'][0] == saved['result'], f'reload settled the interrupted round once (result {saved["result"]})')
    check(s['balance'] == s0['balance'] - 1000 + (2000 if win else 0), f'reload balance {s["balance"]}')
    await pg.reload(); await pg.wait_for_function('window.__RR !== undefined'); await pg.wait_for_timeout(300)
    check((await st(pg))['balance'] == s['balance'], 'second reload does not pay again')
    # 8. settings panel + reduced motion
    await pg.locator('[data-testid=open-settings]').click()
    await pg.wait_for_selector('[data-testid=settings-panel]')
    txt = await pg.locator('[data-testid=settings-panel]').inner_text()
    await pg.screenshot(path=f'{OUT}/audit_settings.png')
    boxes = pg.locator('[data-testid=settings-panel] label.check')
    labels = [await boxes.nth(i).inner_text() for i in range(await boxes.count())]
    rm = [i for i, l in enumerate(labels) if 'motion' in l.lower()]
    check(bool(rm), f'settings panel has reduced-motion toggle {labels}')
    if rm:
        await boxes.nth(rm[0]).locator('input').check()
        saved_s = await pg.evaluate('JSON.parse(localStorage.getItem("royale-roulette:settings:v1")).reducedMotion')
        check(saved_s is True, 'reduced motion saved')
    await pg.keyboard.press('Escape')
    await pg.wait_for_timeout(200)
    check(await pg.locator('[data-testid=settings-panel]').count() == 0, 'Escape closes settings')
    t0 = time.time()
    await pg.locator('[data-testid=play]').click()
    await idle(pg)
    s = await st(pg)
    check(await pg.evaluate('window.__RR.ballNumber()') == s['last']['result'], f'reduced-motion spin lands correctly in {round(time.time()-t0,1)}s')
    # 9. tab hidden stops auto
    await pg.evaluate('''(()=>{const s=JSON.parse(localStorage.getItem("royale-roulette:settings:v1")); s.reducedMotion=false; s.fastSpin=true; localStorage.setItem("royale-roulette:settings:v1", JSON.stringify(s));})()''')
    await pg.reload(); await pg.wait_for_function('window.__RR !== undefined'); await pg.wait_for_timeout(300)
    await pg.locator('[data-testid=mode-auto]').click()
    await pg.locator('[data-testid=auto-rounds]').fill('20')
    await pg.locator('[data-testid=play]').click()
    await pg.wait_for_timeout(500)
    check((await st(pg))['auto']['active'], 'auto running')
    await pg.evaluate('Object.defineProperty(document,"hidden",{configurable:true,get:()=>true}); document.dispatchEvent(new Event("visibilitychange"))')
    await pg.wait_for_function('!window.__RR.state().auto.active && window.__RR.state().phase==="idle"', timeout=30000)
    a = (await st(pg))['auto']
    check(a['lastStop'] == 'hidden' and a['played'] <= 2, f'auto stopped when tab hidden after the current round {a}')
    await pg.evaluate('Object.defineProperty(document,"hidden",{configurable:true,get:()=>false})')
    # 10. refill when low
    await pg.locator('[data-testid=mode-manual]').click()
    await pg.evaluate('window.__RR.engine.wallet.set(50); window.__RR.engine.emit()')
    await pg.wait_for_timeout(200)
    check(await pg.locator('[data-testid=refill]').count() == 1, 'free refill button appears when low')
    await pg.locator('[data-testid=refill]').click()
    await pg.wait_for_timeout(200)
    s = await st(pg)
    check(s['balance'] == 1_000_000 and await pg.locator('[data-testid=refill]').count() == 0, f'refill restored {s["balance"]}')
    # 11. frame times during a normal-speed spin (headless swiftshader: CPU rendering, pessimistic)
    await pg.evaluate('''(()=>{const s=JSON.parse(localStorage.getItem("royale-roulette:settings:v1")); s.fastSpin=false; localStorage.setItem("royale-roulette:settings:v1", JSON.stringify(s));})()''')
    await pg.reload(); await pg.wait_for_function('window.__RR !== undefined'); await pg.wait_for_timeout(300)
    await pg.locator('[data-bet="red"]').click()
    await pg.evaluate('window.__ft=[]; (function f(t){ if(window.__lt) window.__ft.push(t-window.__lt); window.__lt=t; if(window.__ft.length<600) requestAnimationFrame(f)})(performance.now())')
    await pg.locator('[data-testid=play]').click()
    await idle(pg)
    ft = await pg.evaluate('window.__ft')
    ft.sort()
    print(f'  info frame time during spin: median {statistics.median(ft):.1f} ms, p95 {ft[int(len(ft)*.95)]:.1f} ms over {len(ft)} frames')
    check(not errs, f'no page errors {errs[:3]}')
    await ctx.close()

async def android(b, name, w, h):
    print(f'== {name} {w}x{h}')
    ctx, pg, errs = await open_page(b, w, h, True, '?result=17', {'fastSpin': True, 'chip': 100})
    sc = await pg.evaluate('({sh: document.documentElement.scrollHeight, ch: innerHeight, sw: document.documentElement.scrollWidth, cw: innerWidth})')
    check(sc['sh'] <= sc['ch'] and sc['sw'] <= sc['cw'], f'no overflow {sc}')
    for sel in ['[data-testid=play]', '[data-testid=balance]', '[data-bet="n:0"]', '[data-bet="high"]', '[data-testid=undo]', '[data-testid=clear]', '.wheel-canvas', '[data-testid=controls-toggle]']:
        bb = await pg.locator(sel).first.bounding_box()
        ok = bb and bb['x'] >= -1 and bb['y'] >= -1 and bb['x'] + bb['width'] <= w + 1 and bb['y'] + bb['height'] <= h + 1
        check(bool(ok), f'{sel} inside viewport')
    await pg.screenshot(path=f'{OUT}/audit_{name}.png')
    # pinch zoom via real touch events
    z = pg.locator('[data-testid=table-zoom]'); bb = await z.bounding_box()
    cx, cy = bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2
    cdp = await ctx.new_cdp_session(pg)
    pts = lambda d: [{'x': cx - d, 'y': cy}, {'x': cx + d, 'y': cy}]
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pts(30)})
    for d in range(30, 75, 5):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pts(d)})
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await pg.wait_for_timeout(200)
    width = await pg.evaluate('document.querySelector(".table-zoom-inner").style.width')
    check(width not in ('100%', ''), f'pinch zoomed the table (inner width {width})')
    sc = await pg.evaluate('[document.scrollingElement.scrollTop, document.scrollingElement.scrollLeft]')
    check(sc == [0, 0], 'pinch did not scroll/zoom the page')
    await pg.screenshot(path=f'{OUT}/audit_{name}_pinch.png')
    for bid in ['n:17', 'sp:17-20', 'black']:
        await pg.locator(f'[data-bet="{bid}"]').first.scroll_into_view_if_needed()
        await pg.locator(f'[data-bet="{bid}"]').first.tap()
    s = await st(pg)
    check(sorted(s['table']) == ['black', 'n:17', 'sp:17-20'], f'taps placed bets {s["table"]}')
    await pg.locator('[data-testid=play]').tap()
    await idle(pg)
    s = await st(pg)
    check(s['last']['totalReturn'] == 3600 + 1800 + 200 and s['balance'] == 1_000_000 - 300 + 5600, f'payout {s["last"]["totalReturn"]}')
    check(not errs, f'no page errors {errs[:3]}')
    await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'])
        which = sys.argv[1:] or ['desk', 'a360', 'a412']
        for v in which:
            try:
                if v == 'desk': await desk(b)
                elif v == 'a360': await android(b, 'a360', 360, 800)
                elif v == 'a412': await android(b, 'a412', 412, 915)
            except Exception as e:
                fails.append(f'{v} crashed: {e}'); print('  CRASH', e)
        await b.close()
    print('\nFAILURES:' if fails else '\nALL PASSED', *fails, sep='\n  ')
asyncio.run(main())
