/** Messanzeige des Kartenmodus: Bilder je Sekunde beim Bewegen und Rechenzeit je Block im Worker. */
import { nominalKm } from '../geo/mercator.ts';
import type { MapSession } from './map-session.svelte.ts';

/** Gegenden des Messlaufs: Stadt, Gebirge weit und Hochgebirge nah. */
const REGIONS = [
  { name: 'Hamburg', lat: 53.55, lon: 10, metersPerField: 1300 },
  { name: 'Schweiz', lat: 46.8, lon: 8.25, metersPerField: 11_500 },
  { name: 'Tirol', lat: 47.15, lon: 11.3, metersPerField: 6700 },
] as const;

/** So lange wartet der Messlauf höchstens auf Kartendaten, in ms. */
const PATIENCE = 90_000;

const at = (sorted: readonly number[], share: number): number => sorted[Math.floor(share * (sorted.length - 1))] ?? NaN;
const number = (value: number, digits = 0): string =>
  Number.isFinite(value) ? value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '–';

export function frameSummary(intervals: readonly number[]): string {
  if (intervals.length === 0) return 'noch nicht bewegt';
  const sorted = [...intervals].sort((a, b) => a - b);
  return `${number(1000 / at(sorted, 0.5))} Bilder je Sekunde, langsamste 5 % ab ${number(at(sorted, 0.95))} ms`;
}

export function drawSummary(times: readonly number[], images: number): string {
  if (times.length === 0) return 'nichts gezeichnet';
  const sorted = [...times].sort((a, b) => a - b);
  return `Median ${number(at(sorted, 0.5), 1)} ms je Bild, 95 % unter ${number(at(sorted, 0.95), 1)} ms (${images} Blockbilder)`;
}

export function blockSummary(times: readonly number[]): string {
  if (times.length === 0) return 'noch kein Block gerechnet';
  const sorted = [...times].sort((a, b) => a - b);
  return `Median ${number(at(sorted, 0.5), 1)} ms, 90 % unter ${number(at(sorted, 0.9), 1)} ms, längster ${number(at(sorted, 1))} ms (${sorted.length} Blöcke)`;
}

const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));

async function until(done: () => boolean, signal: AbortSignal): Promise<boolean> {
  const end = performance.now() + PATIENCE;
  while (!done()) {
    signal.throwIfAborted();
    if (performance.now() > end) return false;
    await nextFrame();
  }
  return true;
}

/** Immer dieselbe Fahrt von zwölf Sekunden: ziehen, zurück, heraus- und hineinzoomen. */
async function drive(session: MapSession, signal: AbortSignal): Promise<number[]> {
  const { camera } = session;
  const intervals: number[] = [];
  const start = await nextFrame();
  let last = start;
  let zooms = 0;
  const steps = [[7, -1], [8, -1], [9.5, 1], [10.5, 1]] as const;
  camera.dragStart({ x: 0, y: 0 }, start);
  session.held = true;
  try {
    for (let now = await nextFrame(); (now - start) / 1000 < 12; now = await nextFrame()) {
      signal.throwIfAborted();
      intervals.push(now - last);
      last = now;
      const t = (now - start) / 1000;
      if (session.held) {
        // Vier Sekunden nach Osten, drei zurück und etwas nach Süden.
        const x = t < 4 ? -450 * t : -1800 + 700 * Math.min(3, t - 4);
        const y = t < 4 ? 0 : -150 * Math.min(3, t - 4);
        camera.dragMove({ x, y }, now);
        if (t >= 7) {
          session.held = false;
          camera.dragEnd(now + 200);
        }
      }
      if (zooms < steps.length && t >= steps[zooms]![0]) camera.zoom(steps[zooms++]![1], null, now);
    }
  } finally {
    session.held = false;
  }
  return intervals;
}

/** Besucht drei Gegenden mit frischen Workern und fasst Zeiten und Bildraten in Zeilen. */
export async function measureRun(session: MapSession, progress: (text: string) => void, signal: AbortSignal): Promise<string> {
  const lines = [`Messlauf Kartenmodus, Fenster ${innerWidth} × ${innerHeight}, ${number(devicePixelRatio, 2)} Bildpunkte je Punkt`];
  for (const region of REGIONS) {
    progress(`Messlauf: ${region.name} wird geladen …`);
    session.restart();
    session.camera.show(region, performance.now());
    await nextFrame();
    const loaded = await until(() => session.loaded && !session.camera.moving, signal);
    progress(`Messlauf: ${region.name} fährt …`);
    const times: number[] = (session.drawTimes = []);
    const before = session.blockImages;
    const intervals = await drive(session, signal).finally(() => (session.drawTimes = null));
    const images = session.blockImages - before;
    await until(() => session.loaded && !session.camera.moving, signal);
    const km = nominalKm(session.camera.lattice.worldPerMm);
    lines.push(
      `${region.name} (${number(km, 1)} km je Feld)${loaded ? '' : ', Kartendaten unvollständig'}`,
      `  Fahrt: ${frameSummary(intervals)}`,
      `  Zeichnen: ${drawSummary(times, images)}`,
      `  Block: ${blockSummary(session.blockTimes)}`,
    );
  }
  return lines.join('\n');
}
