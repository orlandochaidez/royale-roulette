# Royale Roulette

Free-to-play **European roulette** (single zero) built with React + TypeScript + Vite.
**Virtual credits only. No monetary value. Not real gambling.** No deposits, withdrawals or cash-out.

Play: https://orlandochaidez.com/arcade/royale-roulette/

## Features
- Canvas wheel (37 pockets, correct European order) with a ball that runs against the wheel, drops, bounces on the frets and seats in the pocket. Fast spin and reduced-motion modes.
- Full table: straight, split (incl. 0-1/0-2/0-3), street (incl. 0-1-2/0-2-3 trios), corner (incl. 0-1-2-3 basket), six-line, dozens, columns, red/black, odd/even, 1-18/19-36. Split/street/corner/six-line hit zones sit on the lines and intersections.
- Chips 1 · 10 · 100 · 1K · 10K · 100K · 1M · 10M · 100M · 1B (choose which in Settings), stacking with totals, drop-in and lift-out animations.
- ½, 2×, Undo (Ctrl/Cmd+Z), Clear, Repeat bet, Rebet & Spin. Space = Play.
- Auto mode (off by default): rounds, stop on profit, stop on loss, stops after the current round, when credits run short, and (optional) when the tab is hidden. Only one round can run at a time.
- Last 50 results, statistics panel (frequency, red/black, odd/even, low/high, last 100, wagered/won/net). Past results don't predict future spins.
- Synthesized Web Audio SFX (no audio files), volume + mute, unlocked on first tap.
- Starting balance 1,000,000 (configurable), free refill below 10% of it, progress saved in localStorage.
- Phone layout: wheel on top, table in the middle, collapsible controls sheet, sticky chips + Play dock, zoomable table (buttons or pinch), safe areas, no page scroll. Landscape phones get a side-by-side layout.

## Fairness
- The outcome is drawn in `GameEngine.startRound()` **before** any animation, from `crypto.getRandomValues` with rejection sampling (`src/engine/RandomNumberGenerator.ts`): each number is exactly 1/37. `Math.random` is never used.
- The result never reads the bets, balance or history (a test runs two engines with the same random stream and different bets and gets identical results).
- The wheel animation (`src/engine/spinPlan.ts`) is built from the decided number so the ball ends in that pocket; tests check the landing pocket for every number, speed and many start angles.
- A round interrupted by a reload is settled on load with its already-decided result.

## Structure
```
src/engine/            pure TypeScript, no React
  RandomNumberGenerator.ts  wheel.ts  bets.ts  PayoutCalculator.ts  VirtualWallet.ts
  BetSlip.ts  SpinHistory.ts  AutoMode.ts  GameEngine.ts  spinPlan.ts  chips.ts
src/components/        RouletteWheel, RouletteBall, BettingTable, BettingChip, BettingControls,
                       ManualMode, AutoMode, SpinHistory, StatisticsPanel, SettingsPanel, WinEffects, TableZoom
src/audio/SoundManager.ts
src/game/              settings, storage (try/catch localStorage), count-up hook
```

## Scripts
```
npm install
npm run dev          # dev server
npm test             # vitest: payouts, zero cases, overlaps, wallet, ½/2×, undo/clear, auto, RNG chi-square (370k), angle mapping
npm run build        # production build -> dist/
npm run build:test   # test build -> dist-test/ (honours ?result=N)
python3 tests/e2e.py [d1280|m390|se375|land844]   # Playwright E2E on dist-test
python3 tests/e2e_prod.py                         # smoke test of production dist/
```

### Debug: forcing a result
`?result=N` (or `?result=17,0,26` to cycle) forces outcomes **only** in `npm run dev` and `npm run build:test` builds
(`import.meta.env.DEV || MODE === 'test'`). The production build strips this code; `?result` does nothing there.
In dev/test builds `window.__RR.engine` is also exposed; production exposes only read-only `window.__RR.state()` / `ballNumber()`.

`docs/` holds the built game for GitHub Pages.
