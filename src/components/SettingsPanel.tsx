import { ALL_DENOMS, chipLabel, fmt } from '../engine';
import type { Settings } from '../game/settings';
import { ChipFace } from './BettingChip';

export function SettingsPanel({ s, onChange, onClose, onResetAll, locked, available = [...ALL_DENOMS] }: { s: Settings; onChange: (s: Settings) => void; onClose: () => void; onResetAll: () => void; locked: boolean; available?: number[] }) {
  const toggleDenom = (v: number) => {
    const has = s.denoms.includes(v);
    if (has && s.denoms.length <= 1) return;
    const denoms = (has ? s.denoms.filter((d) => d !== v) : [...s.denoms, v]).sort((a, b) => a - b);
    onChange({ ...s, denoms, denomsSet: true, chip: denoms.includes(s.chip) ? s.chip : denoms[0] });
  };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Settings" data-testid="settings-panel">
        <div className="modal-head">
          <h2>Settings</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <h3>Sound</h3>
        <div className="row">
          <button type="button" className="ghost-btn" onClick={() => onChange({ ...s, muted: !s.muted })}>
            {s.muted ? '🔇 Unmute' : '🔊 Mute'}
          </button>
          <input type="range" min={0} max={1} step={0.05} value={s.volume} aria-label="Volume" onChange={(e) => onChange({ ...s, volume: parseFloat(e.target.value), muted: false })} />
          <span className="muted small">{Math.round(s.volume * 100)}%</span>
        </div>
        <h3>Spin</h3>
        <label className="check">
          <input type="checkbox" checked={s.fastSpin} onChange={(e) => onChange({ ...s, fastSpin: e.target.checked })} /> Fast spin
        </label>
        <label className="check">
          <input type="checkbox" checked={s.skipSpin} onChange={(e) => onChange({ ...s, skipSpin: e.target.checked })} data-testid="skip-spin-setting" /> Skip spin animation (show the result instantly)
        </label>
        <label className="check">
          <input type="checkbox" checked={s.reducedMotion} onChange={(e) => onChange({ ...s, reducedMotion: e.target.checked })} /> Reduced motion (short spin, no zoom, shake or particles)
        </label>
        <h3>Chip denominations</h3>
        <div className="denoms">
          {available.map((v) => (
            <button key={v} type="button" className={`denom ${s.denoms.includes(v) ? 'on' : ''}`} onClick={() => toggleDenom(v)} aria-pressed={s.denoms.includes(v)}>
              <ChipFace value={v} size={30} />
              <span>{chipLabel(v)}</span>
            </button>
          ))}
        </div>
        <h3>Starting balance</h3>
        <div className="row">
          <select
            className="text-input"
            value={s.startingBalance}
            onChange={(e) => onChange({ ...s, startingBalance: parseInt(e.target.value, 10) })}
            aria-label="Starting balance"
          >
            {[10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000, 10_000_000_000].map((v) => (
              <option key={v} value={v}>
                {fmt(v)}
              </option>
            ))}
          </select>
          <button type="button" className="ghost-btn danger" disabled={locked} onClick={onResetAll}>
            Reset credits &amp; stats
          </button>
        </div>
        <p className="note">Used for refills and resets. Virtual credits only. No monetary value. Not real gambling. No deposits, withdrawals or cash-out.</p>
      </div>
    </div>
  );
}
