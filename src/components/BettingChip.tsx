import { useEffect, useRef, useState } from 'react';
import { chipBreakdown, chipColor, chipLabel } from '../engine';

const fontScale = (n: number) => (n <= 2 ? 0.34 : n === 3 ? 0.29 : n === 4 ? 0.24 : 0.2);

/** A chip graphic. `value` picks the color; `label` overrides the text. */
export function ChipFace({ value, label, size, selected, className = '' }: { value: number; label?: string; size: number; selected?: boolean; className?: string }) {
  const c = chipColor(value);
  return (
    <span
      className={`chip-face ${selected ? 'sel' : ''} ${className}`}
      style={{ width: size, height: size, ['--cb' as any]: c.base, ['--ce' as any]: c.edge, color: c.text, fontSize: Math.max(6, size * fontScale((label ?? chipLabel(value)).length)) }}
    >
      <span className="chip-inner">{label ?? chipLabel(value)}</span>
    </span>
  );
}

/** A stack of chips on a betting spot showing the spot's total. Animates in, and out when removed. */
export function BettingChip({ amount, win, size }: { amount: number; win?: boolean; size: number }) {
  const [shown, setShown] = useState(amount);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (amount > 0) {
      window.clearTimeout(timer.current);
      setShown(amount);
      setLeaving(false);
    } else if (shown > 0) {
      setLeaving(true);
      timer.current = window.setTimeout(() => {
        setShown(0);
        setLeaving(false);
      }, 260);
    }
    return () => undefined;
  }, [amount]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (shown <= 0) return null;
  const parts = chipBreakdown(shown);
  const layers = parts.slice(0, Math.min(parts.length, 4)).reverse(); // smallest at bottom of shown layers
  const top = parts[0];
  return (
    <span className={`bet-chip ${leaving ? 'out' : ''} ${win ? 'win' : ''}`} style={{ width: size, height: size }} data-amount={shown}>
      <span className="bet-chip-anim" key={shown}>
        {layers.slice(0, -1).map((v, i) => (
          <span key={i} className="stack-layer" style={{ transform: `translateY(${(layers.length - 1 - i) * 2}px)` }}>
            <ChipFace value={v} size={size} label="" />
          </span>
        ))}
        <ChipFace value={top} size={size} label={chipLabel(shown)} />
      </span>
    </span>
  );
}
