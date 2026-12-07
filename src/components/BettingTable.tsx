/** The European betting layout with hit zones on lines/intersections for splits, streets, corners and six-lines. */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { colorOf, getBet, insideBetId, type Bets } from '../engine';
import { BettingChip } from './BettingChip';

interface Zone {
  id: string;
  x: number; // column units (0..12) across the number grid
  y: number; // row units (0..3)
  kind: 'v' | 'h' | 'pt';
}

const numAt = (c: number, r: number) => 3 * c + 3 - r;

function buildZones(): Zone[] {
  const z: Zone[] = [];
  for (let c = 0; c < 12; c++) {
    for (let r = 0; r < 3; r++) {
      if (c < 11) z.push({ id: insideBetId('split', [numAt(c, r), numAt(c + 1, r)]), x: c + 1, y: r + 0.5, kind: 'v' });
      if (r < 2) z.push({ id: insideBetId('split', [numAt(c, r), numAt(c, r + 1)]), x: c + 0.5, y: r + 1, kind: 'h' });
      if (c < 11 && r < 2)
        z.push({ id: insideBetId('corner', [numAt(c, r), numAt(c, r + 1), numAt(c + 1, r), numAt(c + 1, r + 1)]), x: c + 1, y: r + 1, kind: 'pt' });
    }
    z.push({ id: insideBetId('street', [3 * c + 1, 3 * c + 2, 3 * c + 3]), x: c + 0.5, y: 3, kind: 'h' });
    if (c < 11) z.push({ id: insideBetId('sixline', [3 * c + 1, 3 * c + 2, 3 * c + 3, 3 * c + 4, 3 * c + 5, 3 * c + 6]), x: c + 1, y: 3, kind: 'pt' });
  }
  for (let r = 0; r < 3; r++) z.push({ id: insideBetId('split', [0, 3 - r]), x: 0, y: r + 0.5, kind: 'v' });
  z.push({ id: 'st:0-2-3', x: 0, y: 1, kind: 'pt' });
  z.push({ id: 'st:0-1-2', x: 0, y: 2, kind: 'pt' });
  z.push({ id: 'c:0-1-2-3', x: 0, y: 3, kind: 'pt' });
  // Points go last so they sit on top of the lines.
  return [...z.filter((q) => q.kind !== 'pt'), ...z.filter((q) => q.kind === 'pt')];
}
export const ZONES = buildZones();

interface Props {
  bets: Bets;
  locked: boolean;
  winning: number | null;
  winningBets: string[];
  onBet: (id: string) => void;
  zoom: number;
}

export const BettingTable = memo(function BettingTable({ bets, locked, winning, winningBets, onBet, zoom }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [cell, setCell] = useState(40);
  const [hover, setHover] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const gap = parseFloat(getComputedStyle(el).columnGap) || 4;
      setCell(Math.max(10, (w - 13 * gap) / 14));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [zoom]);
  const hl = useMemo(() => new Set(hover ? getBet(hover).numbers : []), [hover]);
  const winSet = useMemo(() => new Set(winningBets), [winningBets]);
  const chipSize = Math.max(16, Math.min(40, cell * 0.72));
  const zoneChip = Math.max(14, Math.min(34, cell * 0.6));

  const hov = (id: string) => ({
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && setHover(id),
    onPointerLeave: () => setHover((h) => (h === id ? null : h)),
  });
  const click = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!locked) onBet(id);
  };

  const cellBtn = (id: string, label: React.ReactNode, cls: string, style: React.CSSProperties, nums: number[] = []) => {
    const isHl = nums.some((n) => hl.has(n)) || hover === id;
    const isWin = winSet.has(id) || (nums.length === 1 && nums[0] === winning);
    return (
      <button
        key={id}
        type="button"
        className={`tcell ${cls} ${isHl ? 'hl' : ''} ${isWin ? 'win' : ''}`}
        style={style}
        onClick={click(id)}
        data-bet={id}
        aria-label={`Bet ${getBet(id).label}`}
        {...hov(id)}
      >
        <span className="tlabel">{label}</span>
        <BettingChip amount={bets[id] ?? 0} size={chipSize} win={winSet.has(id)} />
      </button>
    );
  };

  const numbers: React.ReactNode[] = [];
  for (let c = 0; c < 12; c++)
    for (let r = 0; r < 3; r++) {
      const n = numAt(c, r);
      numbers.push(cellBtn(`n:${n}`, n, `num ${colorOf(n)}`, { gridColumn: c + 2, gridRow: r + 1 }, [n]));
    }

  return (
    <div className={`table-grid ${locked ? 'locked' : ''}`} ref={ref} style={{ ['--cell' as any]: `${cell}px` }} onPointerLeave={() => setHover(null)}>
      {cellBtn('n:0', 0, 'num green zero', { gridColumn: 1, gridRow: '1 / 4' }, [0])}
      {numbers}
      {[0, 1, 2].map((r) => cellBtn(`col:${3 - r}`, '2:1', 'outline col', { gridColumn: 14, gridRow: r + 1 }))}
      {[1, 2, 3].map((d) => cellBtn(`d:${d}`, getBet(`d:${d}`).label, 'outline dozen', { gridColumn: `${2 + (d - 1) * 4} / span 4`, gridRow: 4 }))}
      {(
        [
          ['low', '1 to 18'],
          ['even', 'Even'],
          ['red', ''],
          ['black', ''],
          ['odd', 'Odd'],
          ['high', '19 to 36'],
        ] as const
      ).map(([id, label], i) => cellBtn(id, label, `outline even-money ${id === 'red' ? 'swatch red' : id === 'black' ? 'swatch black' : ''}`, { gridColumn: `${2 + i * 2} / span 2`, gridRow: 5 }))}
      <div className="zone-layer" style={{ gridColumn: '2 / 14', gridRow: '1 / 4' }}>
        {ZONES.map((z) => (
          <div
            key={z.id}
            role="button"
            tabIndex={-1}
            aria-label={`Bet ${getBet(z.id).label}`}
            className={`zone ${z.kind} ${hover === z.id ? 'hover' : ''}`}
            data-bet={z.id}
            style={{ left: `calc((100% + var(--gap)) * ${z.x} / 12 - var(--gap) / 2)`, top: `calc((100% + var(--gap)) * ${z.y} / 3 - var(--gap) / 2)` }}
            onClick={click(z.id)}
            {...hov(z.id)}
          >
            <BettingChip amount={bets[z.id] ?? 0} size={zoneChip} win={winSet.has(z.id)} />
          </div>
        ))}
      </div>
    </div>
  );
});
