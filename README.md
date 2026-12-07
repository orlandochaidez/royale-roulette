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
- **Royale Coins (RC), exact at any size.** Balances, stats and auto-mode nets are BigInt; saves store the exact
  balance as a string (`balanceExact`, plus the old number field so an older build still loads the save). Round
  amounts stay plain numbers kept exact by a hard 100T table ceiling (x36 < 2^53) and per-game limits
  (`src/engine/limits.ts`); `settleExact` recomputes every payout in BigInt. One shared formatter (`src/engine/rc.ts`)
  and `<RCAmount>` (`src/components/RCAmount.tsx`): compact header balance (5K, 100K, 5M, 20B, 1.5T, truncated, never
  rounded up) with the exact amount on hover, focus or tap. In the Royale Casino hub the host passes Roulette's
  limits: presets 10K to 100M RC, 10K-100M per spot, 1B per round.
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

### Deeper audit
```
python3 tests/audit.py [desk|a360|a412]
```
Clicks all 157 hit zones and checks full-table payouts against an independent Python payout model (results 17, 0, 26),
rapid-click / Space spam (one round only), second `finishRound` pays nothing, big-win FX, AudioContext unlocked by the
first click, refresh mid-round (settled once), settings panel + Escape, reduced motion, tab-hidden auto stop, free refill,
frame times, Android 360x800 / 412x915 layouts and two-finger pinch zoom (real touch events).

## Inside the Royale Casino hub
`App` takes an optional `host` prop. Standalone (`main.tsx`) passes none and nothing changes. The casino hub
(`../royale-casino`) imports this same source and passes a host whose `bank` is its shared wallet:
- `GameEngine({ bank })`: credits move only through `bank.begin` (stake reserved and the round, with its already-drawn
  result, persisted as pending before the spin is shown) and `bank.settle` (idempotent per round id). `beginRound()` /
  `completeRound()` are the async round calls for both modes; the sync `startRound()` refuses in bank mode.
- `payoutForRound(meta)` is the pure function the hub uses to settle a round a reload interrupted.
- `completeRound()` checks `bank.settle()` before recording the round or clearing it. On a failure (lock timeout,
  storage error, a thrown exception) the round stays pending, the table stays locked, a "Settling…/Retry" banner
  shows, and it retries (`SETTLE_RETRY_MS`, the Retry button, tab shown again, network back, any successful wallet
  write). The bank settles by round id, so every retry and any reload recovery pay exactly once. A round the bank
  reports it can never settle (`retryable: false`, e.g. its wallet was reset) releases the table with a notice.
- `beginRound()` reports storage/lock problems as `unavailable`; if `begin` throws after possibly taking the stake, the
  decided round is settled at once (idempotent), so nothing is stranded. `refillAsync()` resolves true only when credits
  were actually added.
- Saves go under the host's `storagePrefix`, so hub play never touches the standalone save.
- The hub's sound / reduced motion / fast mode settings are applied on top; the brand becomes a "‹ Lobby" button.

`docs/` holds the built game for GitHub Pages.
