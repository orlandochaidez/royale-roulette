import { useEffect, useRef, useState } from 'react';

/** Animates up to a higher value; drops instantly to a lower one. Exact integers (BigInt) at any size. */
export function useCountUp(target: bigint, ms = 900, enabled = true): bigint {
  const [v, setV] = useState<bigint>(target);
  const from = useRef<bigint>(target);
  const raf = useRef(0);
  const cur = useRef<bigint>(target);
  useEffect(() => {
    cancelAnimationFrame(raf.current);
    if (!enabled || target <= cur.current) {
      cur.current = target;
      setV(target);
      return;
    }
    from.current = cur.current;
    const span = target - from.current;
    const start = performance.now();
    const step = () => {
      const now = performance.now();
      const u = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - u, 3);
      // BigInt interpolation in 1/10000 steps, landing exactly on target.
      const val = u >= 1 ? target : from.current + (span * BigInt(Math.round(e * 10000))) / 10000n;
      cur.current = val;
      setV(val);
      if (u < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [target, ms, enabled]);
  return v;
}
