/**
 * Pure spin trajectory. The result is decided before this is built; the plan only describes
 * how the wheel and ball move so the ball ends exactly in that result's pocket.
 * Angles: radians, clockwise from 12 o'clock. Wheel turns clockwise, ball runs counter-clockwise.
 */
import { angleForNumber, POCKET_ANGLE } from './wheel';

const TAU = Math.PI * 2;

export type SpinSpeed = 'normal' | 'fast' | 'reduced';

export interface SpinPlan {
  result: number;
  landMs: number; // ball comes to rest in the pocket at this time
  totalMs: number; // result revealed at this time
  wheel0: number;
  wheelBoost: number; // extra wheel speed at t=0 above idle (rad/ms), decays linearly to 0 at totalMs
  idleVel: number; // rad/ms
  pocket: number; // target pocket angle in wheel frame
  D: number; // relative ball travel still to cover at t=0 (positive; the ball moves counter-clockwise)
  wobble: number; // pocket-hop amplitude (radians)
  bounces: number;
}

export const IDLE_VEL = TAU / 30000; // one turn every 30s

export function makeSpinPlan(opts: { result: number; wheel0: number; ballRel0: number; speed: SpinSpeed; jitter?: number }): SpinPlan {
  const { result, wheel0, ballRel0, speed } = opts;
  const j = opts.jitter ?? 0.5; // 0..1 cosmetic variation (not related to the outcome)
  const cfg = {
    normal: { land: 5200 + j * 600, settle: 900, laps: 9 + Math.round(j * 2), boost: TAU / 1600, wobble: POCKET_ANGLE * 1.6, bounces: 3 },
    fast: { land: 2100, settle: 350, laps: 4, boost: TAU / 1400, wobble: POCKET_ANGLE * 0.9, bounces: 2 },
    reduced: { land: 1100, settle: 250, laps: 1, boost: 0, wobble: 0, bounces: 0 },
  }[speed];
  const pocket = angleForNumber(result);
  // rel(0) = pocket + D must equal ballRel0 (mod TAU). D > 0 and rel shrinks to pocket, so the ball
  // runs counter-clockwise relative to (and, early on, absolutely against) the clockwise wheel.
  const diff = (((ballRel0 - pocket) % TAU) + TAU) % TAU;
  const D = diff + cfg.laps * TAU;
  return {
    result,
    landMs: cfg.land,
    totalMs: cfg.land + cfg.settle,
    wheel0,
    wheelBoost: cfg.boost,
    idleVel: IDLE_VEL,
    pocket,
    D,
    wobble: cfg.wobble,
    bounces: cfg.bounces,
  };
}

export function wheelAngleAt(p: SpinPlan, t: number): number {
  const T = p.totalMs;
  const tc = Math.min(Math.max(t, 0), T);
  const boost = p.wheelBoost * (tc - (tc * tc) / (2 * T));
  return p.wheel0 + p.idleVel * Math.max(t, 0) + boost;
}

const WOBBLE_START = 0.8;

/** Ball angle in the wheel's frame. Exactly p.pocket for t >= landMs. */
export function ballRelAt(p: SpinPlan, t: number): number {
  const u = Math.min(Math.max(t / p.landMs, 0), 1);
  if (u >= 1) return p.pocket;
  let rel = p.pocket + p.D * Math.pow(1 - u, 2);
  if (p.wobble > 0 && u > WOBBLE_START) {
    const v = (u - WOBBLE_START) / (1 - WOBBLE_START);
    rel += p.wobble * (1 - v) * Math.sin(Math.PI * p.bounces * v);
  }
  return rel;
}

export function ballAbsAt(p: SpinPlan, t: number): number {
  return wheelAngleAt(p, t) + ballRelAt(p, t);
}

/** Ball radius as a fraction: 1 = outer ball track, 0 = seated in pocket. */
export function ballRadiusAt(p: SpinPlan, t: number): number {
  const u = Math.min(Math.max(t / p.landMs, 0), 1);
  if (u >= 1) return 0;
  const dropStart = 0.5;
  if (u < dropStart) return 1;
  if (u < WOBBLE_START) {
    const s = (u - dropStart) / (WOBBLE_START - dropStart);
    const e = s * s * (3 - 2 * s);
    return 1 - e * 0.8;
  }
  const v = (u - WOBBLE_START) / (1 - WOBBLE_START);
  if (p.bounces === 0) return 0.2 * (1 - v);
  return 0.2 * (1 - v) * Math.abs(Math.cos(Math.PI * p.bounces * v));
}

/** Times (ms) at which the ball hits a pocket divider, for sound sync. */
export function bounceTimes(p: SpinPlan): number[] {
  const out: number[] = [];
  for (let k = 1; k <= p.bounces; k++) {
    const v = (k - 0.5) / p.bounces;
    out.push(p.landMs * (WOBBLE_START + v * (1 - WOBBLE_START)));
  }
  return out;
}
