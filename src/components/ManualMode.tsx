export function PlayButton({ label, onClick, disabled, variant = 'play', testid = 'play' }: { label: string; onClick: () => void; disabled?: boolean; variant?: 'play' | 'stop'; testid?: string }) {
  return (
    <button type="button" className={`play-btn ${variant}`} onClick={onClick} disabled={disabled} data-testid={testid}>
      {label}
    </button>
  );
}

export function ManualMode({ canRepeat, onRepeat, onRebetSpin, locked }: { canRepeat: boolean; onRepeat: () => void; onRebetSpin: () => void; locked: boolean }) {
  return (
    <div className="repeat-row">
      <button type="button" className="ghost-btn" onClick={onRepeat} disabled={!canRepeat || locked} data-testid="repeat">
        ↻ Repeat bet
      </button>
      <button type="button" className="ghost-btn" onClick={onRebetSpin} disabled={!canRepeat || locked} data-testid="rebet-spin">
        ⟳ Rebet &amp; Spin
      </button>
    </div>
  );
}
