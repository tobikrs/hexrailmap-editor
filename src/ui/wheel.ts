/** Mouse wheel or trackpad? The browser does not say, both report as `wheel`. */

/** What of it is in a `WheelEvent`. `wheelDeltaY` is missing in the types, the browsers deliver it. */
export interface WheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  wheelDeltaY?: number;
}

/** Device recognised last and when it reported. */
export interface WheelSource {
  mouse: boolean;
  time: number;
}

/** This long after the last report the recognised device stays, in milliseconds. */
const SAME_SOURCE = 250;

/** A mouse wheel reports whole notches (multiples of 120) without a sideways part. */
export function wheelSource(input: WheelInput, now: number, last: WheelSource): WheelSource {
  if (now - last.time <= SAME_SOURCE) return { mouse: last.mouse, time: now };
  const notches = input.wheelDeltaY ?? 0;
  return {
    mouse: input.deltaMode !== 0 || (input.deltaX === 0 && notches !== 0 && notches % 120 === 0),
    time: now,
  };
}

/** Enlargement when pinching (Ctrl + wheel). */
export const spreadFactor = (deltaY: number): number => Math.exp(-Math.max(-60, Math.min(60, deltaY)) * 0.01);
