/**
 * Canvas European wheel. The outcome is decided by the engine before `spin()` is called;
 * this only animates the ball into that pocket using the pure spin plan.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  WHEEL_ORDER, POCKET_ANGLE, colorOf, angleForNumber, numberUnderBall,
  makeSpinPlan, wheelAngleAt, ballAbsAt, ballRadiusAt, bounceTimes, IDLE_VEL, type SpinPlan, type SpinSpeed,
} from '../engine';
import { drawBall } from './RouletteBall';
import { SoundManager } from '../audio/SoundManager';

export interface WheelHandle {
  spin(result: number, speed: SpinSpeed): Promise<void>;
  /** Put the ball straight into `result`'s pocket with no animation (Skip spin). Ignored while a spin runs. */
  land(result: number): void;
  /** Number under the ball as currently drawn (null while ball is on the track before any spin). */
  ballNumber(): number | null;
  isSpinning(): boolean;
}

interface Props {
  highlight: number | null;
  initialResult: number | null;
}

const TAU = Math.PI * 2;
// Radii as fractions of the wheel radius.
const R_TRACK = 0.915;
const R_POCKET = 0.665;
const R_NUM_OUT = 0.86;
const R_NUM_IN = 0.735;
const R_POCKET_IN = 0.6;

const COL = {
  red: '#fe2247',
  redDark: '#b3142f',
  black: '#2f4553',
  blackDark: '#1e303c',
  green: '#3fa13a',
  greenDark: '#2a7426',
};

function renderStatic(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const R = size / 2;
  g.translate(R, R);
  // Outer rim and ball track
  const rim = g.createRadialGradient(0, 0, R * 0.86, 0, 0, R);
  rim.addColorStop(0, '#0d1b25');
  rim.addColorStop(0.55, '#132733');
  rim.addColorStop(1, '#0a161e');
  g.fillStyle = rim;
  g.beginPath();
  g.arc(0, 0, R, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.06)';
  g.lineWidth = R * 0.008;
  g.beginPath();
  g.arc(0, 0, R * 0.985, 0, TAU);
  g.stroke();

  const wedge = (a: number, r0: number, r1: number) => {
    const a0 = a - POCKET_ANGLE / 2 - Math.PI / 2;
    const a1 = a + POCKET_ANGLE / 2 - Math.PI / 2;
    g.beginPath();
    g.arc(0, 0, r1, a0, a1);
    g.arc(0, 0, r0, a1, a0, true);
    g.closePath();
  };
  WHEEL_ORDER.forEach((n, i) => {
    const a = i * POCKET_ANGLE;
    const col = colorOf(n);
    g.fillStyle = col === 'red' ? COL.red : col === 'green' ? COL.green : COL.black;
    wedge(a, R * R_NUM_IN, R * R_NUM_OUT);
    g.fill();
    g.fillStyle = col === 'red' ? COL.redDark : col === 'green' ? COL.greenDark : COL.blackDark;
    wedge(a, R * R_POCKET_IN, R * R_NUM_IN);
    g.fill();
  });
  // Pocket dividers (frets)
  g.strokeStyle = 'rgba(10,22,30,0.95)';
  g.lineWidth = Math.max(1, R * 0.008);
  for (let i = 0; i < 37; i++) {
    const a = i * POCKET_ANGLE + POCKET_ANGLE / 2 - Math.PI / 2;
    g.beginPath();
    g.moveTo(Math.cos(a) * R * R_POCKET_IN, Math.sin(a) * R * R_POCKET_IN);
    g.lineTo(Math.cos(a) * R * R_NUM_OUT, Math.sin(a) * R * R_NUM_OUT);
    g.stroke();
  }
  g.strokeStyle = 'rgba(255,255,255,0.10)';
  g.lineWidth = Math.max(1, R * 0.006);
  for (const r of [R_NUM_OUT, R_NUM_IN]) {
    g.beginPath();
    g.arc(0, 0, R * r, 0, TAU);
    g.stroke();
  }
  // Numbers
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(R * 0.068)}px Inter, system-ui, sans-serif`;
  WHEEL_ORDER.forEach((n, i) => {
    g.save();
    g.rotate(i * POCKET_ANGLE);
    g.fillText(String(n), 0, -R * ((R_NUM_IN + R_NUM_OUT) / 2));
    g.restore();
  });
  // Inner cone / hub
  const hub = g.createRadialGradient(-R * 0.15, -R * 0.2, R * 0.05, 0, 0, R * R_POCKET_IN);
  hub.addColorStop(0, '#1d3442');
  hub.addColorStop(1, '#0f212e');
  g.fillStyle = hub;
  g.beginPath();
  g.arc(0, 0, R * R_POCKET_IN, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.5)';
  g.lineWidth = R * 0.02;
  g.beginPath();
  g.arc(0, 0, R * R_POCKET_IN - R * 0.01, 0, TAU);
  g.stroke();
  // Gold cross turret
  const gold = g.createLinearGradient(-R * 0.3, -R * 0.3, R * 0.3, R * 0.3);
  gold.addColorStop(0, '#ffd34d');
  gold.addColorStop(0.5, '#f2b10c');
  gold.addColorStop(1, '#c98a00');
  g.strokeStyle = gold;
  g.lineCap = 'round';
  g.lineWidth = R * 0.03;
  const arm = R * 0.3;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + 0.2;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * arm, Math.sin(a) * arm);
    g.stroke();
    g.fillStyle = gold;
    g.beginPath();
    g.arc(Math.cos(a) * arm, Math.sin(a) * arm, R * 0.026, 0, TAU);
    g.fill();
  }
  g.fillStyle = gold;
  g.beginPath();
  g.arc(0, 0, R * 0.075, 0, TAU);
  g.fill();
  g.fillStyle = '#0f212e';
  g.beginPath();
  g.arc(0, 0, R * 0.04, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.beginPath();
  g.arc(-R * 0.025, -R * 0.03, R * 0.014, 0, TAU);
  g.fill();
  return c;
}

export const RouletteWheel = forwardRef<WheelHandle, Props>(function RouletteWheel({ highlight, initialResult }, ref) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const st = useRef({
    wheel: 0,
    ballAbs: 0, // used when ball is free on the track (before first spin)
    ballRel: initialResult == null ? null as number | null : angleForNumber(initialResult),
    ballK: initialResult == null ? 1 : 0, // 1 track, 0 pocket
    plan: null as SpinPlan | null,
    planT: 0, // elapsed spin time, advanced per frame with a clamp so clock jumps cannot skip the animation
    startK: 1,
    bounces: [] as number[],
    landed: false,
    resolve: null as null | (() => void),
    last: 0,
    size: 0,
    dpr: 1,
    img: null as HTMLCanvasElement | null,
    highlight: highlight,
  });
  st.current.highlight = highlight;

  useImperativeHandle(ref, () => ({
    spin(result, speed) {
      const s = st.current;
      if (s.plan) return Promise.reject(new Error('already spinning'));
      const rel0 = s.ballRel ?? s.ballAbs - s.wheel;
      // jitter is cosmetic duration/lap variation from crypto; it does not affect the decided result.
      const jb = new Uint32Array(1);
      crypto.getRandomValues(jb);
      s.plan = makeSpinPlan({ result, wheel0: s.wheel, ballRel0: rel0, speed, jitter: jb[0] / 2 ** 32 });
      s.planT = 0;
      s.startK = s.ballK;
      s.bounces = bounceTimes(s.plan);
      s.landed = false;
      SoundManager.spinStart();
      return new Promise<void>((res) => (s.resolve = res));
    },
    land(result) {
      const s = st.current;
      if (s.plan) return;
      s.ballRel = angleForNumber(result);
      s.ballK = 0;
      SoundManager.land();
    },
    ballNumber() {
      const s = st.current;
      if (s.ballRel == null && !s.plan) return null;
      const t = s.planT;
      if (s.plan) return numberUnderBall(ballAbsAt(s.plan, t), wheelAngleAt(s.plan, t));
      return numberUnderBall(s.wheel + (s.ballRel as number), s.wheel);
    },
    isSpinning: () => st.current.plan != null,
  }));

  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const s = st.current;
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      const size = Math.max(60, Math.floor(Math.min(r.width, r.height)));
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      if (size === s.size && dpr === s.dpr) return;
      s.size = size;
      s.dpr = dpr;
      canvas.style.width = canvas.style.height = size + 'px';
      canvas.width = canvas.height = Math.round(size * dpr);
      s.img = renderStatic(Math.round(size * dpr));
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();
    let raf = 0;
    s.last = performance.now();
    // performance.now() rather than the rAF timestamp: some browsers' rAF clocks are not aligned with it.
    const frame = () => {
      const now = performance.now();
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, now - s.last);
      s.last = now;
      let ballAbs: number;
      let k: number;
      if (s.plan) {
        const p = s.plan;
        s.planT += dt;
        const t = s.planT;
        s.wheel = wheelAngleAt(p, t);
        ballAbs = ballAbsAt(p, t);
        k = ballRadiusAt(p, t);
        if (t < 350) k = s.startK + (k - s.startK) * Math.min(1, t / 350); // lift out of the old pocket
        // Sound sync
        const u = Math.min(1, t / p.landMs);
        SoundManager.setRoll(u < 1 ? (1 - u) * 0.9 + 0.1 : 0);
        SoundManager.setWheel(1 - t / p.totalMs);
        while (s.bounces.length && t >= s.bounces[0]) {
          s.bounces.shift();
          SoundManager.bounce(0.6 + 0.4 * (s.bounces.length / 3));
        }
        if (!s.landed && t >= p.landMs) {
          s.landed = true;
          SoundManager.land();
        }
        if (t >= p.totalMs) {
          s.ballRel = p.pocket;
          s.ballK = 0;
          s.plan = null;
          SoundManager.stopLoops();
          const r = s.resolve;
          s.resolve = null;
          r?.();
        }
      } else {
        s.wheel += IDLE_VEL * dt;
        if (s.ballRel != null) {
          ballAbs = s.wheel + s.ballRel;
          k = 0;
        } else {
          ballAbs = s.ballAbs;
          k = 1;
        }
      }
      s.ballK = k;
      if (s.plan) s.ballRel = null;
      draw(ctx, s, ballAbs, k, now);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      // If the layout swaps mid-spin, finish the round immediately (the result was already decided).
      if (s.plan) {
        s.ballRel = s.plan.pocket;
        s.ballK = 0;
        s.plan = null;
        SoundManager.stopLoops();
        const r = s.resolve;
        s.resolve = null;
        r?.();
      }
    };
  }, []);

  return (
    <div className="wheel-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} className="wheel-canvas" aria-label="Roulette wheel" role="img" />
    </div>
  );
});

function draw(ctx: CanvasRenderingContext2D, s: { wheel: number; size: number; dpr: number; img: HTMLCanvasElement | null; highlight: number | null }, ballAbs: number, k: number, now: number) {
  const W = ctx.canvas.width;
  const R = W / 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, W);
  if (!s.img) return;
  ctx.save();
  ctx.translate(R, R);
  ctx.rotate(s.wheel);
  ctx.drawImage(s.img, -R, -R);
  if (s.highlight != null) {
    const a = angleForNumber(s.highlight) - Math.PI / 2;
    const pulse = 0.55 + 0.35 * Math.sin(now / 180);
    ctx.save();
    ctx.shadowColor = 'rgba(255,255,255,0.9)';
    ctx.shadowBlur = R * 0.06;
    ctx.strokeStyle = `rgba(255,255,255,${pulse})`;
    ctx.lineWidth = Math.max(1.5, R * 0.014);
    ctx.beginPath();
    ctx.arc(0, 0, R * R_NUM_OUT, a - POCKET_ANGLE / 2, a + POCKET_ANGLE / 2);
    ctx.arc(0, 0, R * R_POCKET_IN, a + POCKET_ANGLE / 2, a - POCKET_ANGLE / 2, true);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  // Static lighting: soft top highlight and bottom shade (does not rotate).
  const light = ctx.createRadialGradient(R * 0.7, R * 0.5, R * 0.1, R, R, R);
  light.addColorStop(0, 'rgba(255,255,255,0.07)');
  light.addColorStop(0.6, 'rgba(255,255,255,0.0)');
  light.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.arc(R, R, R, 0, TAU);
  ctx.fill();
  // Ball
  const rr = R * (R_POCKET + k * (R_TRACK - R_POCKET));
  const x = R + Math.sin(ballAbs) * rr;
  const y = R - Math.cos(ballAbs) * rr;
  drawBall(ctx, x, y, R * 0.034, R, R);
}
