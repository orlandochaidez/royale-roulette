# Smoke test of the PRODUCTION build (dist/): ?result is ignored, outcomes come from crypto RNG.
# Plays 3 real rounds, checks ball pocket == engine result and balance math from the settlement.
import asyncio, threading, functools, http.server, socketserver, os, sys
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', sys.argv[1] if len(sys.argv) > 1 else 'dist')
URL = sys.argv[2] if len(sys.argv) > 2 else None
def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT); h.log_message = lambda *a: None
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(('127.0.0.1', 8795), h) as s: s.serve_forever()
if not URL: threading.Thread(target=serve, daemon=True).start()
async def main():
    fails = []
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 800})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        base = URL or 'http://127.0.0.1:8795/index.html'
        await pg.goto(base); await pg.evaluate('localStorage.clear()')
        await pg.goto(base + '?result=7')
        await pg.wait_for_function('window.__RR')
        has_engine = await pg.evaluate('"engine" in window.__RR')
        print('engine hook exposed:', has_engine); fails += ['engine exposed in prod'] if has_engine else []
        await pg.locator('.side-foot input[type=checkbox]').check()
        await pg.click('[data-chip="1000"]')
        for bid in ['n:7', 'red', 'col:1', 'sp:0-1']: await pg.click(f'[data-bet="{bid}"]')
        results = []
        for i in range(3):
            before = (await pg.evaluate('window.__RR.state()'))['balance']
            await pg.click('[data-testid=play]')
            await pg.wait_for_function('!window.__RR.isSpinning() && window.__RR.state().phase === "idle"', timeout=20000)
            st = await pg.evaluate('window.__RR.state()'); ball = await pg.evaluate('window.__RR.ballNumber()')
            L = st['last']; results.append(L['result'])
            ok = ball == L['result'] and st['balance'] == before - L['totalStake'] + L['totalReturn']
            print(f'round {i+1}: result {L["result"]} ball {ball} stake {L["totalStake"]} return {L["totalReturn"]} balance {before}->{st["balance"]}', 'ok' if ok else 'FAIL')
            if not ok: fails.append(f'round {i+1}')
        print('results', results, '(forced 7 ignored unless random)')
        print('errors', errs); fails += errs
        await b.close()
    print('ALL PASSED' if not fails else f'FAILURES {fails}')
asyncio.run(main())
