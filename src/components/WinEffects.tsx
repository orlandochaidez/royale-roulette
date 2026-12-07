/** Chip particle burst for big wins (canvas overlay). Purely cosmetic. */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { CHIP_COLORS } from '../engine';

export interface FxHandle {
  burst(count?: number): void;
}

interface P { x: number; y: number; vx: number; vy: number; r: number; rot: number; vr: number; c: string; e: string; life: number }

export const WinEffects = forwardRef<FxHandle>(function WinEffects(_, ref) {
  const cv = useRef<HTMLCanvasElement>(null);
  const parts = useRef<P[]>([]);
  const raf = useRef(0);
  const seed = useRef(7);
  const rnd = () => ((seed.current = (Math.imul(seed.current, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const run = () => {
    const c = cv.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    let last = performance.now();
    const step = () => {
      const now = performance.now();
      const dt = Math.min(40, now - last) / 16.67;
      last = now;
      const dpr = c.width / c.clientWidth || 1;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, c.clientWidth, c.clientHeight);
      parts.current = parts.current.filter((p) => p.life > 0 && p.y < c.clientHeight + 40);
      for (const p of parts.current) {
        p.vy += 0.32 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.life -= dt;
        g.save();
        g.translate(p.x, p.y);
        g.scale(Math.cos(p.rot), 1);
        g.globalAlpha = Math.min(1, p.life / 30);
        g.fillStyle = p.e;
        g.beginPath();
        g.arc(0, 0, p.r, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = p.c;
        g.beginPath();
        g.arc(0, 0, p.r * 0.78, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.7)';
        g.setLineDash([p.r * 0.4, p.r * 0.35]);
        g.lineWidth = p.r * 0.18;
        g.beginPath();
        g.arc(0, 0, p.r * 0.6, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }
      if (parts.current.length) raf.current = requestAnimationFrame(step);
      else g.clearRect(0, 0, c.clientWidth, c.clientHeight);
    };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(step);
  };
  useImperativeHandle(ref, () => ({
    burst(count = 70) {
      const c = cv.current;
      if (!c) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = c.clientWidth * dpr;
      c.height = c.clientHeight * dpr;
      const cols = Object.values(CHIP_COLORS);
      const w = c.clientWidth, h = c.clientHeight;
      for (let i = 0; i < count; i++) {
        const col = cols[Math.floor(rnd() * cols.length)];
        parts.current.push({
          x: w / 2 + (rnd() - 0.5) * w * 0.3,
          y: h * 0.42,
          vx: (rnd() - 0.5) * 16,
          vy: -6 - rnd() * 12,
          r: 6 + rnd() * 8,
          rot: rnd() * 6,
          vr: (rnd() - 0.5) * 0.4,
          c: col.base,
          e: col.edge,
          life: 90 + rnd() * 60,
        });
      }
      run();
    },
  }));
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return <canvas ref={cv} className="fx-canvas" aria-hidden />;
});
