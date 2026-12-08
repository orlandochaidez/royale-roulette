/**
 * Royale Coins amount, the one display used by Roulette and every screen of the Royale Casino hub.
 * Shows the compact form (5K, 100K, 5M, 20B, 1.5T). Hover (desktop), keyboard focus, or a tap (phones) shows the
 * exact full balance. Virtual credits only. No monetary value.
 */
import { useEffect, useRef, useState } from 'react';
import { formatRCCompact, formatRCFull, RC_CODE, RC_NAME, tryRC, type RCInput } from '../engine/rc';
import './RCAmount.css';

export interface RCAmountProps {
  value: RCInput;
  /** compact (default) or always the exact number */
  mode?: 'compact' | 'full';
  /** append " RC" after the number */
  unit?: boolean;
  /** where the exact-amount bubble sits relative to the number */
  align?: 'start' | 'center' | 'end';
  /** show a leading + for positive values (nets) */
  signed?: boolean;
  className?: string;
  testId?: string;
  /** exact value used for data-value (defaults to value); lets an animated display keep the true balance in the DOM */
  exact?: RCInput;
}

export function RCAmount({ value, mode = 'compact', unit = false, align = 'center', signed = false, className = '', testId, exact }: RCAmountProps) {
  const v = tryRC(value) ?? 0n;
  const ex = tryRC(exact ?? value) ?? v;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>(0);
  const sign = signed && v > 0n ? '+' : '';
  const short = sign + (mode === 'compact' ? formatRCCompact(v) : formatRCFull(v));
  const full = `${signed && ex > 0n ? '+' : ''}${formatRCFull(ex)} ${RC_CODE}`;
  const differs = mode === 'compact' && (ex >= 1000n || ex <= -1000n);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close, true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 4000);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      window.clearTimeout(timer.current);
    };
  }, [open]);
  return (
    <span
      ref={ref}
      className={`rc-amt ${differs ? 'has-tip' : ''} ${open ? 'open' : ''} align-${align} ${className}`}
      data-testid={testId}
      data-value={ex.toString()}
      data-compact={short}
      tabIndex={differs ? 0 : undefined}
      role={differs ? 'button' : undefined}
      aria-label={`${formatRCFull(ex)} ${RC_NAME}`}
      onClick={
        differs
          ? (e) => {
              // A tap (or click) toggles the exact amount; hover already shows it on desktop.
              e.stopPropagation();
              setOpen((o) => !o);
            }
          : undefined
      }
      onKeyDown={
        differs
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setOpen((o) => !o);
              } else if (e.key === 'Escape') setOpen(false);
            }
          : undefined
      }
    >
      <span className="rc-num">{short}</span>
      {unit && <span className="rc-unit"> {RC_CODE}</span>}
      {differs && (
        <span className="rc-tip" role="tooltip" data-testid={testId ? `${testId}-exact` : undefined}>
          {full}
        </span>
      )}
    </span>
  );
}
