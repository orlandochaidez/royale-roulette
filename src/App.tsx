import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { GameEngine, fmt, colorOf, formatRCCompact, rcForHook, normalizeLimits, ALL_DENOMS, type Settlement, type SaveData, type AutoConfig, type RoundBank, type BetLimits } from './engine';
import { RCAmount } from './components/RCAmount';
import { RouletteWheel, type WheelHandle } from './components/RouletteWheel';
import { BettingTable } from './components/BettingTable';
import { BettingControls, ChipCarousel, TotalAmount } from './components/BettingControls';
import { ManualMode, PlayButton } from './components/ManualMode';
import { AutoMode } from './components/AutoMode';
import { SpinHistory } from './components/SpinHistory';
import { StatisticsPanel } from './components/StatisticsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { WinEffects, type FxHandle } from './components/WinEffects';
import { TableZoom, ZOOMS } from './components/TableZoom';
import { SoundManager } from './audio/SoundManager';
import { loadSettings, saveSettings, forcedResultsFromUrl, SAVE_KEY, SETTINGS_KEY, type Settings } from './game/settings';
import { loadJSON, saveJSON } from './game/storage';
import { useCountUp } from './game/useCountUp';

type Mode = 'manual' | 'auto';

interface WinPop {
  id: number;
  result: number;
  net: number;
  ret: number;
  mult: number;
  big: boolean;
}

const DISCLAIMER = 'Virtual credits only. No monetary value. Not real gambling.';

function useMedia(q: string) {
  const get = () => {
    try {
      return window.matchMedia(q).matches;
    } catch {
      return false;
    }
  };
  const [m, setM] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const f = () => setM(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [q]);
  return m;
}

/**
 * When the game runs inside the Royale Casino hub as a native module, the hub passes a host:
 * credits move only through its shared wallet (bank), saves use their own keys, and the
 * hub's global sound / motion / fast-mode settings are applied on top of the game's own.
 * Standalone play (main.tsx) passes no host and behaves exactly as before.
 */
export interface RouletteHost {
  bank: RoundBank;
  storagePrefix: string;
  settings?: { muted?: boolean; reducedMotion?: boolean; fastSpin?: boolean };
  onExit: () => void;
  onFullscreen?: () => void;
  /** The hub's per-game bet limits and chip presets for Roulette (registry config). */
  limits?: Partial<BetLimits>;
}

export default function App({ host }: { host?: RouletteHost } = {}) {
  const settingsKey = host ? `${host.storagePrefix}settings` : SETTINGS_KEY;
  const saveKey = host ? `${host.storagePrefix}save` : SAVE_KEY;
  // Chip presets: the host's (hub limits) or the standalone chips.
  const limits = useMemo(() => (host?.limits ? normalizeLimits(host.limits) : null), [host?.limits]);
  const availableDenoms = limits ? limits.presets : [...ALL_DENOMS];
  const [settings, setSettingsState] = useState<Settings>(() => withPresets({ ...loadSettings(settingsKey), ...stripUndef(host?.settings) }, limits?.presets));
  const engine = useMemo(
    () => new GameEngine({ startingBalance: settings.startingBalance, save: loadJSON<SaveData>(saveKey), forcedResults: forcedResultsFromUrl(), bank: host?.bank, limits: limits ?? undefined }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => engine.attachBank(), [engine]);
  const hm = host?.settings?.muted, hr = host?.settings?.reducedMotion, hf = host?.settings?.fastSpin;
  useEffect(() => {
    if (!host) return;
    setSettingsState((prev) => ({ ...prev, ...stripUndef({ muted: hm, reducedMotion: hr, fastSpin: hf }) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hm, hr, hf]);
  useSyncExternalStore(
    (f) => engine.subscribe(f),
    () => engine.version,
  );
  const wheel = useRef<WheelHandle>(null);
  const fx = useRef<FxHandle>(null);
  const [mode, setMode] = useState<Mode>('manual');
  const [spinning, setSpinning] = useState(false);
  const [settled, setSettled] = useState<Settlement | null>(null);
  const [pop, setPop] = useState<WinPop | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [shake, setShake] = useState(false);
  const [, forceAuto] = useState(0);
  const roundLock = useRef(false);
  const desktop = useMedia('(min-width: 760px) and (orientation: landscape)');
  const coarse = useMedia('(pointer: coarse)');

  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s);
    saveSettings(s, settingsKey);
  }, [settingsKey]);

  // Sound settings
  useEffect(() => {
    SoundManager.setVolume(settings.volume);
    SoundManager.setMuted(settings.muted);
  }, [settings.volume, settings.muted]);
  useEffect(() => {
    engine.setStartingBalance(settings.startingBalance);
  }, [engine, settings.startingBalance]);

  // Unlock audio on first gesture.
  useEffect(() => {
    const u = () => SoundManager.unlock();
    window.addEventListener('pointerdown', u, { capture: true });
    window.addEventListener('keydown', u, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', u, { capture: true });
      window.removeEventListener('keydown', u, { capture: true });
    };
  }, []);

  // Persist after every change.
  useEffect(() => {
    const off = engine.subscribe(() => saveJSON(saveKey, engine.serialize()));
    return () => {
      off();
    };
  }, [engine, saveKey]);
  useEffect(() => {
    saveJSON(saveKey, engine.serialize());
  }, [engine, saveKey]);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout((flash as any)._t);
    (flash as any)._t = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const speed = settings.reducedMotion ? 'reduced' : settings.fastSpin ? 'fast' : 'normal';
  const skipSpin = settings.skipSpin;

  /** Show a settled round: result box, win pop, sound, big-win effects. */
  const reveal = useCallback(
    (s: Settlement) => {
      setSettled(s);
      SoundManager.reveal();
      const big = s.totalReturn >= s.totalStake * 10 && s.net > 0;
      if (s.totalReturn > 0) {
        setPop({ id: Date.now(), result: s.result, net: s.net, ret: s.totalReturn, mult: s.totalReturn / s.totalStake, big });
        window.setTimeout(() => (big ? SoundManager.bigWin() : SoundManager.win()), 120);
        if (big && !settings.reducedMotion) {
          fx.current?.burst(90);
          setShake(true);
          window.setTimeout(() => setShake(false), 700);
        }
      } else {
        setPop({ id: Date.now(), result: s.result, net: s.net, ret: 0, mult: 0, big: false });
        SoundManager.lose();
      }
    },
    [settings.reducedMotion],
  );
  // A round whose first settle failed and that a retry settled later: show its result then.
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  useEffect(() => engine.onLateSettle((s) => revealRef.current(s)), [engine]);
  // Retry a stuck settle as soon as the page is back or the network returns; stop timers on unmount.
  useEffect(() => {
    const kick = () => {
      if (!document.hidden && engine.settleIssue?.retryable && !roundLock.current) void engine.retrySettle();
    };
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', kick);
    return () => {
      window.removeEventListener('online', kick);
      document.removeEventListener('visibilitychange', kick);
      engine.dispose();
    };
  }, [engine]);

  /** Runs exactly one round. Returns the settlement, or null if it could not start or could not be settled yet. */
  const playRound = useCallback(async (): Promise<Settlement | null> => {
    if (roundLock.current || engine.phase !== 'idle') return null;
    roundLock.current = true;
    const r = await engine.beginRound();
    if (!r.ok) {
      roundLock.current = false;
      flash(
        r.reason === 'empty'
          ? 'Place a bet first'
          : r.reason === 'insufficient'
            ? 'Not enough credits for these bets'
            : r.reason === 'limit'
              ? limitMsg(engine.limits)
              : r.reason === 'unavailable'
              ? "Couldn't reach your credits. Try again."
              : 'Round in progress',
      );
      return null;
    }
    setSpinning(true);
    setSettled(null);
    setPop(null);
    if (skipSpin) {
      // Skip spin: the result was already decided by beginRound(); show it at once. Settlement below is unchanged.
      wheel.current?.land(r.result);
    } else {
      try {
        await wheel.current!.spin(r.result, speed);
      } catch {
        /* wheel busy: cannot happen with the round lock */
      }
    }
    let s: Settlement | null = null;
    try {
      s = await engine.completeRound();
    } finally {
      roundLock.current = false;
      setSpinning(false);
    }
    if (!s) return null; // not confirmed yet: the settle banner shows, retries run, the result shows when it lands
    reveal(s);
    return s;
  }, [engine, flash, speed, skipSpin, reveal]);

  // Auto mode loop: one round at a time, decision after each settled round.
  const autoRunning = useRef(false);
  const runAuto = useCallback(async () => {
    if (autoRunning.current) return;
    autoRunning.current = true;
    const a = engine.auto;
    try {
      for (;;) {
        const d = a.decide(engine.balance, engine.tableTotal);
        forceAuto((x) => x + 1);
        if (!d.go) break;
        const s = await playRound();
        if (!s) {
          a.requestStop('user');
          a.decide(engine.balance, engine.tableTotal);
          break;
        }
        a.roundSettled(s.net);
        forceAuto((x) => x + 1);
        await new Promise((res) => window.setTimeout(res, settings.fastSpin || settings.reducedMotion ? 350 : 900));
      }
    } finally {
      autoRunning.current = false;
      forceAuto((x) => x + 1);
    }
  }, [engine, playRound, settings.fastSpin, settings.reducedMotion]);

  const startAuto = () => {
    if (engine.tableTotal <= 0) return flash('Place bets on the table first');
    if (BigInt(engine.tableTotal) > engine.balance) return flash('Not enough credits for these bets');
    engine.auto.start(settings.auto);
    void runAuto();
  };
  const stopAuto = () => {
    engine.auto.requestStop('user');
    forceAuto((x) => x + 1);
  };

  // Stop auto when the tab is hidden (if enabled).
  useEffect(() => {
    const f = () => {
      if (document.hidden && engine.auto.active && engine.auto.cfg.pauseWhenHidden) {
        engine.auto.requestStop('hidden');
        forceAuto((x) => x + 1);
      }
    };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [engine]);

  const locked = spinning || engine.phase !== 'idle' || engine.auto.active;
  const scaleOff = locked || !engine.canScale;
  const toggleSkip = () => {
    SoundManager.click();
    setSettings({ ...settings, skipSpin: !settings.skipSpin });
  };

  const onBet = useCallback(
    (id: string) => {
      if (locked) return;
      const r = engine.place(id, settings.chip);
      if (r.ok) {
        SoundManager.chipPlace();
        setSettled(null);
      } else if (r.reason === 'insufficient') flash('Not enough credits');
      else if (r.reason === 'limit') flash(limitMsg(engine.limits));
    },
    [engine, settings.chip, locked, flash],
  );
  const op = (fn: () => { ok: boolean; reason?: string }, sound: 'place' | 'remove' | 'click', fail?: string, msgs?: { limit?: string; min?: string }) => {
    if (locked) return;
    const r = fn();
    if (r.ok) {
      setSettled(null);
      if (sound === 'place') SoundManager.chipPlace();
      else if (sound === 'remove') SoundManager.chipRemove();
      else SoundManager.click();
    } else if (fail && r.reason === 'insufficient') flash(fail);
    else if (r.reason === 'limit') flash(msgs?.limit ?? limitMsg(engine.limits));
    else if (r.reason === 'min' && msgs?.min) flash(msgs.min);
  };
  const onUndo = () => op(() => engine.undo(), 'remove');
  const onClear = () => op(() => engine.clear(), 'remove');
  const onHalf = () =>
    op(() => engine.half(), 'remove', 'Not enough credits for these bets', { min: `Can't halve: every bet would drop below the ${formatRCCompact(engine.limits.minBet)} RC minimum` });
  const onDouble = () =>
    op(() => engine.double(), 'place', 'Not enough credits to double', { limit: `Can't double: ${limitMsg(engine.limits).replace('Table limits: ', 'limits are ')}` });
  const onRepeat = () => op(() => engine.repeat(), 'place', 'Not enough credits to repeat');
  const onRebetSpin = () => {
    if (locked) return;
    if (engine.tableTotal === 0 || !sameBets(engine.slip.current, engine.lastBets)) {
      const r = engine.repeat();
      if (!r.ok) return flash(r.reason === 'insufficient' ? 'Not enough credits to rebet' : 'No previous bet');
    }
    SoundManager.chipPlace();
    void playRound();
  };
  const onPlay = () => {
    SoundManager.click();
    if (mode === 'auto') return engine.auto.active ? stopAuto() : startAuto();
    void playRound();
  };

  // Keyboard: space = play, ctrl/cmd+z = undo
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      // Escape closes a panel even while focus sits on one of its inputs (checkbox, slider, select).
      if (e.key === 'Escape') {
        setShowStats(false);
        setShowSettings(false);
        return;
      }
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (showModalRef.current) return;
      if (e.code === 'Space') {
        e.preventDefault();
        onPlayRef.current();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        onUndoRef.current();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const showModalRef = useRef(false);
  showModalRef.current = showStats || showSettings;
  const onPlayRef = useRef(onPlay);
  onPlayRef.current = onPlay;
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;

  const skipRef = useRef(settings.skipSpin);
  skipRef.current = settings.skipSpin;
  // Test/debug hook (read-only in production; engine exposed only in dev/test builds).
  useEffect(() => {
    const hook: any = {
      ballNumber: () => wheel.current?.ballNumber() ?? null,
      isSpinning: () => !!wheel.current?.isSpinning() || roundLock.current,
      state: () => ({
        balance: rcForHook(engine.balance),
        balanceExact: engine.balance.toString(),
        limits: { ...engine.limits },
        table: { ...engine.slip.current },
        total: engine.tableTotal,
        phase: engine.phase,
        last: engine.lastSettlement,
        history: engine.history.last(50),
        auto: { active: engine.auto.active, played: engine.auto.played, lastStop: engine.auto.lastStop },
        settleIssue: engine.settleIssue ? { ...engine.settleIssue } : null,
        skipSpin: skipRef.current,
      }),
    };
    if (import.meta.env.DEV || import.meta.env.MODE === 'test') hook.engine = engine;
    (window as any).__RR = hook;
  }, [engine]);

  const balance = useCountUp(engine.balance, 900, !settings.reducedMotion);
  const lastResult = settled?.result ?? (spinning ? null : engine.history.last(1)[0] ?? null);
  const winning = settled ? settled.result : null;
  const winningBets = settled?.winningBetIds ?? EMPTY;
  const total = engine.tableTotal;
  const autoActive = engine.auto.active;
  const unsettled = !spinning && engine.phase !== 'idle'; // a round waiting for the wallet to confirm its payout
  const playLabel = unsettled ? 'Settling…' : mode === 'auto' ? (autoActive ? (engine.auto.stopRequested ? 'Stopping…' : 'Stop Autobet') : 'Start Autobet') : spinning ? 'Spinning…' : 'Play';
  const playDisabled = unsettled || (mode === 'auto' ? (!autoActive && (spinning || total === 0)) || (autoActive && !!engine.auto.stopRequested) : spinning || total === 0);

  const modeTabs = (
    <div className="mode-toggle" role="tablist">
      {(['manual', 'auto'] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="tab"
          aria-selected={mode === m}
          className={mode === m ? 'on' : ''}
          disabled={autoActive || spinning}
          onClick={() => {
            SoundManager.click();
            setMode(m);
          }}
          data-testid={`mode-${m}`}
        >
          {m === 'manual' ? 'Manual' : 'Auto'}
        </button>
      ))}
    </div>
  );

  const autoPanel = mode === 'auto' && (
    <AutoMode
      cfg={settings.auto}
      onCfg={(auto: AutoConfig) => setSettings({ ...settings, auto })}
      active={autoActive}
      played={engine.auto.played}
      net={engine.auto.net}
      lastStop={engine.auto.lastStop}
    />
  );

  const refill = engine.canRefill && (
    <button
      type="button"
      className="refill-btn"
      data-testid="refill"
      onClick={() => {
        void engine.refillAsync().then((ok) => {
          if (ok) {
            SoundManager.win();
            flash(`Free refill: ${fmt(engine.startingBalance)} RC`);
          } else flash("Couldn't refill right now. Try again.");
        });
      }}
    >
      Free refill
    </button>
  );

  const balancePill = (
    <div className="balance-pill" title={DISCLAIMER}>
      <span className="coin">◆</span>
      <RCAmount className="bal" value={balance} exact={engine.balance} testId="balance" align="center" />
      {refill}
    </div>
  );

  const iconButtons = (
    <div className="top-icons">
      <button type="button" className="icon-btn" aria-label="Statistics" onClick={() => setShowStats(true)}>
        📊
      </button>
      <button type="button" className="icon-btn" aria-label={settings.muted ? 'Unmute' : 'Mute'} data-testid="mute" onClick={() => setSettings({ ...settings, muted: !settings.muted })}>
        {settings.muted ? '🔇' : '🔊'}
      </button>
      <button type="button" className="icon-btn" aria-label="Settings" data-testid="open-settings" onClick={() => setShowSettings(true)}>
        ⚙︎
      </button>
      {host?.onFullscreen && (
        <button type="button" className="icon-btn" aria-label="Full screen" data-testid="hub-fullscreen" onClick={host.onFullscreen}>
          ⛶
        </button>
      )}
    </div>
  );

  const resultBox = (
    <div className={`result-box ${lastResult == null ? '' : colorOf(lastResult)} ${settled ? 'pop' : ''}`} data-testid="result-box" key={settled ? `r${engine.history.data.spins}` : 'idle'}>
      {lastResult ?? ''}
    </div>
  );

  const winPop = pop && (
    <div className={`win-pop ${pop.ret > 0 ? 'won' : 'lost'} ${pop.ret > 0 && pop.net < 0 ? 'partial' : ''} ${pop.big ? 'big' : ''}`} key={pop.id} data-testid="win-pop">
      {pop.ret > 0 ? (
        <>
          <span className="mult">{pop.mult.toFixed(2)}×</span>
          <span className="amt">
            <span className="coin">◆</span> {formatRCCompact(pop.ret)}
          </span>
          {pop.big && <span className="bigtag">BIG WIN</span>}
        </>
      ) : (
        <span className="amt">No win · {pop.result}</span>
      )}
    </div>
  );

  const wheelArea = (
    <div className={`wheel-area ${spinning && !settings.reducedMotion && !skipSpin ? 'zoom' : ''}`}>
      {resultBox}
      <div className="wheel-holder">
        <RouletteWheel ref={wheel} highlight={winning} initialResult={engine.history.last(1)[0] ?? null} />
        {winPop}
      </div>
    </div>
  );

  const table = (
    <div className="table-area">
      <TableZoom zoom={zoom} setZoom={setZoom}>
        <BettingTable bets={engine.slip.current} locked={locked} winning={winning} winningBets={winningBets} onBet={onBet} zoom={zoom} />
      </TableZoom>
      <div className="under-table">
        <button type="button" className="text-btn" onClick={onUndo} disabled={locked || !engine.slip.canUndo} data-testid="undo">
          ↶ Undo
        </button>
        <div className="scale-btns" role="group" aria-label="Scale bets">
          <button type="button" className="scale-btn" onClick={onHalf} disabled={scaleOff} data-testid="bet-half" aria-label="Halve all bets" title="Halve every bet (½×)">
            ½×
          </button>
          <button type="button" className="scale-btn" onClick={onDouble} disabled={scaleOff} data-testid="bet-double" aria-label="Double all bets" title="Double every bet (2×)">
            2×
          </button>
        </div>
        {(!desktop || coarse) && (
          <div className="zoom-btns">
            <button type="button" className="icon-btn small" aria-label="Zoom out" onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.findIndex((z) => z >= zoom) - 1)] ?? 1)} disabled={zoom <= 1}>
              −
            </button>
            <span className="muted small">{zoom.toFixed(1)}×</span>
            <button type="button" className="icon-btn small" aria-label="Zoom in" data-testid="zoom-in" onClick={() => setZoom(ZOOMS.find((z) => z > zoom + 0.01) ?? 2.5)} disabled={zoom >= 2.5}>
              +
            </button>
          </div>
        )}
        <button type="button" className="text-btn" onClick={onClear} disabled={locked || engine.slip.isEmpty} data-testid="clear">
          Clear ⟲
        </button>
      </div>
    </div>
  );

  const playBtn = <PlayButton label={playLabel} onClick={onPlay} disabled={playDisabled} variant={mode === 'auto' && autoActive ? 'stop' : 'play'} />;
  const manualExtras = mode === 'manual' && <ManualMode canRepeat={!!engine.lastBets} onRepeat={onRepeat} onRebetSpin={onRebetSpin} locked={locked} />;

  const modals = (
    <>
      {showStats && (
        <StatisticsPanel
          history={engine.history}
          onClose={() => setShowStats(false)}
          onReset={() => {
            engine.history.reset();
            engine.emit();
          }}
        />
      )}
      {showSettings && (
        <SettingsPanel
          available={availableDenoms}
          s={settings}
          onChange={setSettings}
          onClose={() => setShowSettings(false)}
          locked={locked}
          onResetAll={() => {
            engine.resetAll();
            setSettled(null);
            flash('Credits and stats reset');
          }}
        />
      )}
      {engine.settleIssue && <SettleBanner engine={engine} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );

  if (desktop) {
    return (
      <div className={`app desktop ${shake ? 'shake' : ''}`}>
        <aside className="sidebar">
          {modeTabs}
          <BettingControls denoms={settings.denoms} chip={settings.chip} onChip={(chip) => setSettings({ ...settings, chip })} total={total} onHalf={onHalf} onDouble={onDouble} locked={scaleOff} />
          {playBtn}
          <label className="check skip-check">
            <input type="checkbox" checked={settings.skipSpin} onChange={toggleSkip} data-testid="skip-spin" /> Skip spin animation
          </label>
          {manualExtras}
          {autoPanel}
          <div className="side-spacer" />
          <div className="side-foot">
            <div className="sound-row">
              <button type="button" className="icon-btn small" onClick={() => setSettings({ ...settings, muted: !settings.muted })} aria-label="Mute">
                {settings.muted ? '🔇' : '🔊'}
              </button>
              <input type="range" min={0} max={1} step={0.05} value={settings.muted ? 0 : settings.volume} aria-label="Volume" onChange={(e) => setSettings({ ...settings, volume: parseFloat(e.target.value), muted: false })} />
            </div>
            <label className="check small">
              <input type="checkbox" checked={settings.fastSpin} onChange={(e) => setSettings({ ...settings, fastSpin: e.target.checked })} /> Fast spin
            </label>
            <p className="disclaimer">{DISCLAIMER}</p>
          </div>
        </aside>
        <main className="main">
          <header className="topbar">
            {host ? <HostBack host={host} /> : <Brand />}
            {balancePill}
            {iconButtons}
          </header>
          <div className="stage">
            {wheelArea}
            <div className="table-col">
              <SpinHistory results={engine.history.last(50)} onOpenStats={() => setShowStats(true)} />
              {table}
            </div>
          </div>
        </main>
        <WinEffects ref={fx} />
        {modals}
      </div>
    );
  }

  return (
    <div className={`app mobile ${shake ? 'shake' : ''} ${controlsOpen ? 'controls-open' : ''}`}>
      <header className="topbar">
        {host ? <HostBack host={host} compact /> : <Brand compact />}
        {balancePill}
        {iconButtons}
      </header>
      {wheelArea}
      <SpinHistory results={engine.history.last(50)} onOpenStats={() => setShowStats(true)} />
      {table}
      <div className="bottom-dock">
        <button type="button" className="dock-handle" onClick={() => setControlsOpen(!controlsOpen)} aria-expanded={controlsOpen} data-testid="controls-toggle">
          <span>
            {mode === 'auto' ? 'Auto' : 'Manual'} · Bet <b>{fmt(total)}</b>
          </span>
          <span className="chev">{controlsOpen ? '▾' : '▴'}</span>
        </button>
        {controlsOpen && (
          <div className="dock-panel">
            {modeTabs}
            <TotalAmount total={total} onHalf={onHalf} onDouble={onDouble} disabled={scaleOff} />
            {manualExtras}
            {autoPanel}
            <p className="disclaimer">{DISCLAIMER}</p>
          </div>
        )}
        <div className="dock-row">
          <ChipCarousel denoms={settings.denoms} chip={settings.chip} onChip={(chip) => setSettings({ ...settings, chip })} />
          <button
            type="button"
            className={`skip-toggle ${settings.skipSpin ? 'on' : ''}`}
            onClick={toggleSkip}
            aria-pressed={settings.skipSpin}
            aria-label="Skip spin animation"
            title="Skip spin animation"
            data-testid="skip-spin"
          >
            <span aria-hidden>⏭</span>
            <small>{settings.skipSpin ? 'Skip on' : 'Skip'}</small>
          </button>
          {playBtn}
        </div>
        {!controlsOpen && <p className="disclaimer tiny">{DISCLAIMER}</p>}
      </div>
      <WinEffects ref={fx} />
      {modals}
    </div>
  );
}

const EMPTY: string[] = [];

/** Keep the chip denominations inside the host's presets (hub limits). */
function withPresets(s: Settings, presets: number[] | undefined): Settings {
  if (!presets || !presets.length) return s;
  // A subset the player picked themselves is kept; anything else (standalone defaults, or a rack saved
  // before new presets existed) becomes all presets, so new chips reach existing players.
  const chosen = s.denomsSet === true && s.denoms.length > 0 && s.denoms.every((d) => presets.includes(d));
  const denoms = chosen ? s.denoms : [...presets];
  const chip = denoms.includes(s.chip) ? s.chip : denoms[0];
  return { ...s, denoms, chip };
}

function limitMsg(l: BetLimits) {
  return `Table limits: ${formatRCCompact(l.minBet)} to ${formatRCCompact(l.maxBet)} RC per bet, ${formatRCCompact(l.maxRoundStake)} RC per round`;
}

function sameBets(a: Record<string, number>, b: Record<string, number> | null) {
  if (!b) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

function Brand({ compact }: { compact?: boolean }) {
  return (
    <div className="brand">
      <svg viewBox="0 0 32 32" width={compact ? 22 : 26} height={compact ? 22 : 26} aria-hidden>
        <circle cx="16" cy="16" r="15" fill="#0f212e" stroke="#f2b10c" strokeWidth="2" />
        <path d="M8 20 L9.5 11 L13 15 L16 9 L19 15 L22.5 11 L24 20 Z" fill="#f2b10c" />
        <rect x="8" y="21" width="16" height="2.6" rx="1" fill="#f2b10c" />
      </svg>
      {!compact && (
        <span className="brand-name">
          Royale <b>Roulette</b>
        </span>
      )}
      {compact && (
        <span className="brand-name sm">
          Royale <b>Roulette</b>
        </span>
      )}
    </div>
  );
}

function stripUndef<T extends object>(o: T | undefined): Partial<T> {
  const out: Partial<T> = {};
  if (!o) return out;
  for (const [k, v] of Object.entries(o)) if (v !== undefined) (out as any)[k] = v;
  return out;
}

function HostBack({ host, compact }: { host: RouletteHost; compact?: boolean }) {
  return (
    <button type="button" className="brand host-back" onClick={host.onExit} data-testid="hub-home" aria-label="Back to the casino lobby">
      <span className="host-back-arrow" aria-hidden>
        ‹
      </span>
      <span className={`brand-name ${compact ? 'sm' : ''}`}>
        {compact ? 'Lobby' : (
          <>
            Royale <b>Roulette</b>
          </>
        )}
      </span>
    </button>
  );
}

/** Shown while a banked round's payout is not confirmed by the wallet (or was refused for good). */
function SettleBanner({ engine }: { engine: GameEngine }) {
  const i = engine.settleIssue!;
  if (!i.retryable)
    return (
      <div className="settle-banner bad" role="alert" data-testid="settle-banner" data-state="failed">
        <span>This round couldn't be settled: the casino wallet no longer has it ({i.reason}). Check History in the lobby.</span>
        <button type="button" onClick={() => engine.dismissSettleIssue()} data-testid="settle-dismiss">
          OK
        </button>
      </div>
    );
  return (
    <div className="settle-banner" role="status" aria-live="polite" data-testid="settle-banner" data-state={i.autoRetry ? 'retrying' : 'stuck'}>
      <span className="settle-spin" aria-hidden />
      <span>{i.autoRetry ? `Settling your round… (retry ${i.attempts})` : "Couldn't save this round's result yet. Your round is safe and will pay once."}</span>
      <button type="button" onClick={() => void engine.retrySettle()} data-testid="settle-retry">
        Retry
      </button>
    </div>
  );
}
