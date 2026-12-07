import { describe, it, expect } from 'vitest';
import {
  WHEEL_ORDER, angleForNumber, numberAtWheelAngle, numberUnderBall, POCKET_ANGLE,
  makeSpinPlan, ballAbsAt, wheelAngleAt, ballRadiusAt, bounceTimes, type SpinSpeed,
} from '../src/engine';

describe('wheel angle mapping', () => {
  it('round-trips every number, including near pocket edges', () => {
    for (const n of WHEEL_ORDER) {
      const a = angleForNumber(n);
      expect(numberAtWheelAngle(a)).toBe(n);
      expect(numberAtWheelAngle(a + POCKET_ANGLE * 0.49)).toBe(n);
      expect(numberAtWheelAngle(a - POCKET_ANGLE * 0.49)).toBe(n);
      expect(numberAtWheelAngle(a + Math.PI * 2 * 5)).toBe(n);
      expect(numberAtWheelAngle(a - Math.PI * 2 * 3)).toBe(n);
    }
  });
  it('neighbours are correct', () => {
    expect(numberAtWheelAngle(POCKET_ANGLE)).toBe(32);
    expect(numberAtWheelAngle(-POCKET_ANGLE)).toBe(26);
  });
  it('ball under rotated wheel', () => {
    const wheel = 1.234;
    expect(numberUnderBall(wheel + angleForNumber(19), wheel)).toBe(19);
  });
});

describe('spin plan lands in the decided pocket', () => {
  const speeds: SpinSpeed[] = ['normal', 'fast', 'reduced'];
  it('for every number, speed and many start angles', () => {
    let seed = 7;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    for (const speed of speeds) {
      for (let n = 0; n <= 36; n++) {
        for (let k = 0; k < 8; k++) {
          const p = makeSpinPlan({ result: n, wheel0: rnd() * 100 - 50, ballRel0: rnd() * 20 - 10, speed, jitter: rnd() });
          for (const t of [p.landMs, p.landMs + 1, (p.landMs + p.totalMs) / 2, p.totalMs, p.totalMs + 5000]) {
            expect(numberUnderBall(ballAbsAt(p, t), wheelAngleAt(p, t))).toBe(n);
            expect(ballRadiusAt(p, t)).toBe(0);
          }
        }
      }
    }
  });
  it('ball starts where it was and moves opposite to the wheel', () => {
    const p = makeSpinPlan({ result: 5, wheel0: 2, ballRel0: 0.7, speed: 'normal' });
    const rel0 = ballAbsAt(p, 0) - wheelAngleAt(p, 0);
    expect(Math.abs(Math.cos(rel0) - Math.cos(0.7))).toBeLessThan(1e-9);
    expect(Math.abs(Math.sin(rel0) - Math.sin(0.7))).toBeLessThan(1e-9);
    expect(ballAbsAt(p, 100)).toBeLessThan(ballAbsAt(p, 0)); // counter-clockwise
    expect(wheelAngleAt(p, 100)).toBeGreaterThan(wheelAngleAt(p, 0)); // clockwise
    expect(ballRadiusAt(p, 0)).toBe(1);
  });
  it('radius stays in [0,1] and bounce times are before landing', () => {
    const p = makeSpinPlan({ result: 0, wheel0: 0, ballRel0: 0, speed: 'normal' });
    for (let t = 0; t <= p.totalMs; t += 10) {
      const r = ballRadiusAt(p, t);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
    }
    for (const b of bounceTimes(p)) {
      expect(b).toBeLessThan(p.landMs);
      expect(ballRadiusAt(p, b)).toBeLessThan(1e-9);
    }
  });
});
