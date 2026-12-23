/** Mausrad oder Trackpad? Der Browser sagt es nicht, beide melden sich als `wheel`. */

/** Was davon in einem `WheelEvent` steht. `wheelDeltaY` fehlt in den Typen, die Browser liefern es. */
export interface WheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  wheelDeltaY?: number;
}

/** Zuletzt erkanntes Gerät und wann es sich gemeldet hat. */
export interface WheelSource {
  mouse: boolean;
  time: number;
}

/** So lange nach der letzten Meldung bleibt es beim erkannten Gerät, in Millisekunden. */
const SAME_SOURCE = 250;

/** Ein Mausrad meldet ganze Rasten (Vielfache von 120) ohne seitlichen Anteil. */
export function wheelSource(input: WheelInput, now: number, last: WheelSource): WheelSource {
  if (now - last.time <= SAME_SOURCE) return { mouse: last.mouse, time: now };
  const notches = input.wheelDeltaY ?? 0;
  return {
    mouse: input.deltaMode !== 0 || (input.deltaX === 0 && notches !== 0 && notches % 120 === 0),
    time: now,
  };
}

/** Vergrößerung beim Spreizen (Strg + Rad). */
export const spreadFactor = (deltaY: number): number => Math.exp(-Math.max(-60, Math.min(60, deltaY)) * 0.01);
