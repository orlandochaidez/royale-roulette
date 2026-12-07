/** European wheel layout and angle <-> number mapping (pure, no rendering). */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7,
  28, 12, 35, 3, 26,
] as const;

export const RED_NUMBERS: ReadonlySet<number> = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export type PocketColor = 'red' | 'black' | 'green';

export function colorOf(n: number): PocketColor {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

export const POCKETS = WHEEL_ORDER.length; // 37
export const POCKET_ANGLE = (Math.PI * 2) / POCKETS;
const TAU = Math.PI * 2;

export function normAngle(a: number): number {
  const r = a % TAU;
  return r < 0 ? r + TAU : r;
}

/** Index of a number on the wheel (0 at index 0). */
export function pocketIndex(n: number): number {
  const i = WHEEL_ORDER.indexOf(n as (typeof WHEEL_ORDER)[number]);
  if (i < 0) throw new RangeError(`not a roulette number: ${n}`);
  return i;
}

/**
 * Angle (radians, clockwise from 12 o'clock, in the wheel's own frame) of the centre of a number's pocket.
 */
export function angleForNumber(n: number): number {
  return pocketIndex(n) * POCKET_ANGLE;
}

/** Which number's pocket contains the given angle in the wheel's own frame. */
export function numberAtWheelAngle(a: number): number {
  const i = Math.round(normAngle(a) / POCKET_ANGLE) % POCKETS;
  return WHEEL_ORDER[i];
}

/** Number under a ball at absolute angle `ball`, when the wheel is rotated by `wheel`. */
export function numberUnderBall(ball: number, wheel: number): number {
  return numberAtWheelAngle(ball - wheel);
}
