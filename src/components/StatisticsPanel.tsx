import { colorOf, fmt, type SpinHistory } from '../engine';
import { RCAmount } from './RCAmount';
import { ResultDot } from './SpinHistory';

function Bar({ a, b, la, lb, ca, cb }: { a: number; b: number; la: string; lb: string; ca: string; cb: string }) {
  const t = a + b || 1;
  return (
    <div className="ratio">
      <div className="ratio-labels">
        <span>
          {la} {a} ({Math.round((a / t) * 100)}%)
        </span>
        <span>
          {lb} {b} ({Math.round((b / t) * 100)}%)
        </span>
      </div>
      <div className="ratio-bar">
        <span style={{ width: `${(a / t) * 100}%`, background: ca }} />
        <span style={{ width: `${(b / t) * 100}%`, background: cb }} />
      </div>
    </div>
  );
}

export function StatisticsPanel({ history, onClose, onReset }: { history: SpinHistory; onClose: () => void; onReset: () => void }) {
  const d = history.data;
  const s = history.summary();
  const max = Math.max(1, ...d.counts);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Statistics" data-testid="stats-panel">
        <div className="modal-head">
          <h2>Statistics</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="note">Past results don't predict future spins. Every spin is independent: each number is always 1 in 37.</p>
        <div className="stat-grid3">
          <div className="stat">
            <span>Spins</span>
            <b>{fmt(d.spins)}</b>
          </div>
          <div className="stat">
            <span>Wagered</span>
            <b>
              <RCAmount value={history.wagered} align="center" testId="stat-wagered" />
            </b>
          </div>
          <div className="stat">
            <span>Won</span>
            <b>
              <RCAmount value={history.won} align="center" testId="stat-won" />
            </b>
          </div>
          <div className="stat wide">
            <span>Net</span>
            <b className={history.net >= 0n ? 'pos' : 'neg'} data-testid="stat-net" data-value={history.net.toString()}>
              <RCAmount value={history.net} signed align="center" />
            </b>
          </div>
        </div>
        <h3>Red / Black / Zero</h3>
        <Bar a={s.red} b={s.black} la="Red" lb="Black" ca="#fe2247" cb="#4a6475" />
        <div className="muted small">Zero: {s.green}</div>
        <h3>Odd / Even</h3>
        <Bar a={s.odd} b={s.even} la="Odd" lb="Even" ca="#5fa8ff" cb="#9b7bff" />
        <h3>Low / High</h3>
        <Bar a={s.low} b={s.high} la="1-18" lb="19-36" ca="#ffb547" cb="#2ed3a0" />
        <h3>Number frequency</h3>
        <div className="freq">
          {d.counts.map((c, n) => (
            <div key={n} className="freq-col" title={`${n}: ${c}`}>
              <div className="freq-bar-wrap">
                <div className={`freq-bar ${colorOf(n)}`} style={{ height: `${(c / max) * 100}%` }} />
              </div>
              <span className="freq-n">{n}</span>
              <span className="freq-c">{c}</span>
            </div>
          ))}
        </div>
        <h3>Last 100 results</h3>
        <div className="last100">{d.recent.length ? d.recent.map((n, i) => <ResultDot key={i} n={n} />) : <span className="muted small">No spins yet</span>}</div>
        <button type="button" className="ghost-btn danger" onClick={onReset}>
          Reset statistics
        </button>
      </div>
    </div>
  );
}
