import type { AutoConfig, AutoStopReason } from '../engine';
import { fmt } from '../engine';

const REASONS: Record<AutoStopReason, string> = {
  user: 'Stopped',
  rounds: 'All rounds played',
  profit: 'Profit target reached',
  loss: 'Loss limit reached',
  credits: 'Not enough credits',
  empty: 'Place bets first',
  hidden: 'Paused: tab was hidden',
};

function NumField({ label, value, onChange, disabled, placeholder, testid }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean; placeholder?: string; testid?: string }) {
  return (
    <div className="field-group">
      <label className="field-label">{label}</label>
      <input
        className="text-input"
        inputMode="numeric"
        value={value === 0 ? '' : String(value)}
        placeholder={placeholder}
        disabled={disabled}
        data-testid={testid}
        onChange={(e) => {
          const v = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10);
          onChange(Number.isSafeInteger(v) ? v : 0);
        }}
      />
    </div>
  );
}

export function AutoMode({ cfg, onCfg, active, played, net, lastStop }: { cfg: AutoConfig; onCfg: (c: AutoConfig) => void; active: boolean; played: number; net: bigint; lastStop: AutoStopReason | null }) {
  return (
    <div className="auto-panel">
      <NumField label="Number of Rounds (blank = ∞)" value={cfg.rounds} onChange={(rounds) => onCfg({ ...cfg, rounds })} disabled={active} placeholder="∞" testid="auto-rounds" />
      <div className="two-col">
        <NumField label="Stop on Profit" value={cfg.stopOnProfit} onChange={(stopOnProfit) => onCfg({ ...cfg, stopOnProfit })} disabled={active} placeholder="Off" />
        <NumField label="Stop on Loss" value={cfg.stopOnLoss} onChange={(stopOnLoss) => onCfg({ ...cfg, stopOnLoss })} disabled={active} placeholder="Off" />
      </div>
      <label className="check">
        <input type="checkbox" checked={cfg.pauseWhenHidden} onChange={(e) => onCfg({ ...cfg, pauseWhenHidden: e.target.checked })} />
        Stop when tab is hidden
      </label>
      <div className={`auto-status ${active ? 'on' : ''}`} data-testid="auto-status">
        {active ? (
          <>
            <span className="dot-live" /> Auto running · round {played + 1}
            {cfg.rounds ? ` of ${cfg.rounds}` : ''} · net {net >= 0n ? '+' : ''}
            {fmt(net)}
          </>
        ) : lastStop ? (
          <>Auto off · {REASONS[lastStop]} · {played} rounds, net {net >= 0n ? '+' : ''}{fmt(net)}</>
        ) : (
          <>Auto off. Uses the bets on the table each round.</>
        )}
      </div>
    </div>
  );
}
