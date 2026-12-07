import { colorOf } from '../engine';

export function ResultDot({ n, big }: { n: number; big?: boolean }) {
  return <span className={`rdot ${colorOf(n)} ${big ? 'big' : ''}`}>{n}</span>;
}

/** Last 50 results, newest first. */
export function SpinHistory({ results, onOpenStats }: { results: number[]; onOpenStats: () => void }) {
  return (
    <div className="history" data-testid="history">
      <div className="history-dots">
        {results.length === 0 ? <span className="muted small">No spins yet</span> : results.slice(0, 50).map((n, i) => <ResultDot key={results.length - i} n={n} />)}
      </div>
      <button type="button" className="icon-btn small" onClick={onOpenStats} aria-label="Statistics" data-testid="open-stats">
        📊
      </button>
    </div>
  );
}
