import { useEffect, useRef } from 'react';
import { chipLabel, fmt } from '../engine';
import { ChipFace } from './BettingChip';
import { SoundManager } from '../audio/SoundManager';

export function ChipCarousel({ denoms, chip, onChip, disabled }: { denoms: number[]; chip: number; onChip: (v: number) => void; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => {
    SoundManager.click();
    ref.current?.scrollBy({ left: dir * 120, behavior: 'smooth' });
  };
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('.chip-btn.sel');
    if (el && ref.current) {
      const box = ref.current;
      const l = el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2;
      box.scrollTo({ left: l });
    }
  }, []);
  return (
    <div className="chip-carousel">
      <button type="button" className="car-arrow" aria-label="Previous chips" onClick={() => scroll(-1)}>
        ‹
      </button>
      <div className="chip-track" ref={ref}>
        {denoms.map((v) => (
          <button
            key={v}
            type="button"
            className={`chip-btn ${v === chip ? 'sel' : ''}`}
            aria-label={`Chip ${chipLabel(v)}`}
            aria-pressed={v === chip}
            data-chip={v}
            disabled={disabled}
            onClick={() => {
              SoundManager.click();
              onChip(v);
            }}
          >
            <ChipFace value={v} size={34} selected={v === chip} />
          </button>
        ))}
      </div>
      <button type="button" className="car-arrow" aria-label="More chips" onClick={() => scroll(1)}>
        ›
      </button>
    </div>
  );
}

export function TotalAmount({ total, onHalf, onDouble, disabled }: { total: number; onHalf: () => void; onDouble: () => void; disabled?: boolean }) {
  return (
    <div className="field-group">
      <label className="field-label">Total Amount</label>
      <div className="amount-row">
        <div className="amount-input" data-testid="total">
          <span className="amount-val">{fmt(total)}</span>
          <span className="coin" aria-hidden>
            ◆
          </span>
        </div>
        <button type="button" className="amt-btn" onClick={onHalf} disabled={disabled} aria-label="Half bet">
          ½
        </button>
        <button type="button" className="amt-btn" onClick={onDouble} disabled={disabled} aria-label="Double bet">
          2×
        </button>
      </div>
    </div>
  );
}

export function BettingControls(props: {
  denoms: number[];
  chip: number;
  onChip: (v: number) => void;
  total: number;
  onHalf: () => void;
  onDouble: () => void;
  locked: boolean;
}) {
  return (
    <>
      <div className="field-group">
        <label className="field-label">
          Chip Value <b>{fmt(props.chip)}</b> <span className="coin">◆</span>
        </label>
        <ChipCarousel denoms={props.denoms} chip={props.chip} onChip={props.onChip} />
      </div>
      <TotalAmount total={props.total} onHalf={props.onHalf} onDouble={props.onDouble} disabled={props.locked} />
    </>
  );
}
