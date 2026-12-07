import { useEffect, useRef, useState } from 'react';

/** Animates up to a higher value; drops instantly to a lower one. Integers only. */
export function useCountUp(target: number, ms = 900, enabled = true) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  const raf = useRef(0);
  const cur = useRef(target);
  useEffect(() => {
    cancelAnimationFrame(raf.current);
    if (!enabled || target <= cur.current) {
      cur.current = target;
      setV(target);
      return;
    }
    from.current = cur.current;
    const start = performance.now();
    const step = () => {
      const now = performance.now();
      const u = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - u, 3);
      const val = Math.round(from.current + (target - from.current) * e);
      cur.current = val;
      setV(val);
      if (u < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [target, ms, enabled]);
  return v;
}
