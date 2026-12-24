import { distance, fieldCenter, parseField, type Point } from './hex.ts';
import { numberOwners, numbersFor, type Place, type PlaceKind, type Plan } from './plan.ts';
import { MAX_TOWN_NUMBERS, SPECIAL_NUMBERS, TOWN_NUMBERS } from './rules.ts';

/** Kleinste freie Nummer oder `null`, wenn alle vergeben sind. */
export function nextNumber(plan: Plan, kind: PlaceKind): number | null {
  const owners = numberOwners(plan, kind);
  return numbersFor(plan, kind).find((n) => !owners.has(n)) ?? null;
}

/** So viele Gegenden wie Zehnerstellen, je Gegend so viele Nummern wie Einerstellen. */
const REGIONS = 6;
const REGION_SIZE = 6;

const centerOf = (place: Place): Point => {
  const { col, row } = parseField(place.field);
  return fieldCenter(col, row);
};

/** Rang von Nordwest nach Südost. */
const diagonal = (p: Point) => p.x + p.y;

/**
 * Passen die Orte in den freien Platz, ohne einen zu teilen? `sizes[n]` ist die Zahl der Orte mit
 * n Nummern. Gesucht ist je Zahl untergebrachter Dreier die größte Zahl an Zweiern; Einer füllen
 * jede Lücke.
 */
function fits(room: readonly number[], sizes: readonly number[]): boolean {
  const [, ones = 0, twos = 0, threes = 0] = sizes;
  if (ones + 2 * twos + 3 * threes > room.reduce((a, b) => a + b, 0)) return false;
  let best = new Map([[0, 0]]);
  for (const free of room) {
    const next = new Map<number, number>();
    for (const [t, pairs] of best) {
      for (let more = 0; 3 * more <= free && t + more <= threes; more++) {
        const sum = pairs + Math.floor((free - 3 * more) / 2);
        next.set(t + more, Math.max(next.get(t + more) ?? 0, sum));
      }
    }
    best = next;
  }
  return (best.get(threes) ?? -1) >= twos;
}

/**
 * Teilt Orte in sechs räumlich zusammenhängende Gegenden mit höchstens sechs Nummern. `sizes` nennt
 * die Zahl der Nummern je Ort (1 bis 3, zusammen höchstens 36); ein Ort wird nie geteilt. Die
 * Gegenden sind so gleich groß, wie es die Orte zulassen.
 *
 * Start in der Reihenfolge von Nordwest nach Südost, danach teilen je zwei Gegenden ihre Orte
 * bestmöglich neu auf, bis sich nichts mehr verbessert.
 */
export function regionGroups(points: readonly Point[], sizes: readonly number[]): number[] {
  const total = sizes.reduce((a, b) => a + b, 0);
  const order = points.map((_, i) => i).sort((a, b) => diagonal(points[a]!) - diagonal(points[b]!));
  const groups = new Array<number>(points.length).fill(0);
  const room = new Array<number>(REGIONS).fill(REGION_SIZE);
  const open = [0, 0, 0, 0];
  for (const size of sizes) open[size]!++;
  let done = 0;
  for (const i of order) {
    const size = sizes[i]!;
    const wish = Math.floor((done * REGIONS) / total);
    open[size]!--;
    const group = room
      .map((_, g) => g)
      .sort((a, b) => Math.abs(a - wish) - Math.abs(b - wish))
      .find((g) => size <= room[g]! && fits(room.map((r, k) => (k === g ? r - size : r)), open));
    if (group === undefined) throw new Error('Mehr Nummern als Platz in den Gegenden');
    groups[i] = group;
    room[group]! -= size;
    done += size;
  }

  for (let round = 0, improved = true; improved && round < 60; round++) {
    improved = false;
    const centers = room.map((_, g) => center(points, sizes, groups, g));
    for (let a = 0; a < REGIONS; a++) {
      for (let b = a + 1; b < REGIONS; b++) {
        if (split(points, sizes, groups, a, b, centers)) improved = true;
      }
    }
  }
  return groups;
}

function center(points: readonly Point[], sizes: readonly number[], groups: number[], g: number): Point {
  const sum = { x: 0, y: 0, n: 0 };
  points.forEach((p, i) => {
    if (groups[i] !== g) return;
    sum.x += p.x * sizes[i]!;
    sum.y += p.y * sizes[i]!;
    sum.n += sizes[i]!;
  });
  return { x: sum.x / (sum.n || 1), y: sum.y / (sum.n || 1) };
}

/** Teilt die Orte zweier Gegenden neu auf: möglichst gleich groß, dann möglichst kurze Wege. */
function split(
  points: readonly Point[],
  sizes: readonly number[],
  groups: number[],
  a: number,
  b: number,
  centers: readonly Point[],
): boolean {
  const items = groups.flatMap((g, i) => (g === a || g === b ? [i] : []));
  const total = items.reduce((sum, i) => sum + sizes[i]!, 0);
  // Mehraufwand, wenn der Ort zu a statt zu b gehört.
  const extra = (i: number) =>
    sizes[i]! * (distance(points[i]!, centers[a]!) ** 2 - distance(points[i]!, centers[b]!) ** 2);
  const imbalance = (load: number) => Math.abs(2 * load - total);

  // Beste Auswahl für a je Zahl der Nummern.
  let best = new Map<number, { cost: number; chosen: number[] }>([[0, { cost: 0, chosen: [] }]]);
  for (const i of items) {
    const next = new Map(best);
    for (const [load, { cost, chosen }] of best) {
      const sum = load + sizes[i]!;
      const candidate = cost + extra(i);
      if (sum <= REGION_SIZE && candidate < (next.get(sum)?.cost ?? Infinity)) {
        next.set(sum, { cost: candidate, chosen: [...chosen, i] });
      }
    }
    best = next;
  }
  const own = items.filter((i) => groups[i] === a);
  const now = {
    load: own.reduce((sum, i) => sum + sizes[i]!, 0),
    cost: own.reduce((sum, i) => sum + extra(i), 0),
  };
  const [winner] = [...best]
    .filter(([load]) => total - load <= REGION_SIZE)
    .sort(([l1, s1], [l2, s2]) => imbalance(l1) - imbalance(l2) || s1.cost - s2.cost);
  if (!winner) return false;
  const [load, { cost, chosen }] = winner;
  const fairer = imbalance(load) < imbalance(now.load);
  if (!fairer && !(imbalance(load) === imbalance(now.load) && cost < now.cost - 1e-6)) return false;
  for (const i of items) groups[i] = chosen.includes(i) ? a : b;
  return true;
}

/**
 * Nummeriert Orte nach Gegend: sechs Gegenden von Nordwest nach Südost bekommen die Zehnerstellen,
 * innerhalb der Gegend läuft die Einerstelle ebenso. Die Nummern eines Ortes liegen nebeneinander.
 *
 * `wanted` nennt die Zahl der Nummern je Ort, ohne Angabe bleibt sie wie bisher. Orte ohne Nummer
 * bekommen eine, solange noch welche frei sind. Sonderziele werden von links oben nach rechts unten
 * gezählt.
 */
export function numberPlaces(
  places: readonly Place[],
  wanted: (place: Place) => number = (place) => place.numbers.length,
): Place[] {
  let free = TOWN_NUMBERS.length;
  const count = new Map<Place, number>();
  const give = (place: Place, wish: number) => {
    const size = Math.min(wish, MAX_TOWN_NUMBERS, free);
    if (size > 0) count.set(place, size);
    free -= Math.max(0, size);
  };
  const all = places.filter((p) => p.kind === 'town');
  for (const place of all) give(place, wanted(place));
  for (const place of all) if (!count.has(place)) give(place, 1);

  const towns = [...count.keys()];
  const groups = regionGroups(towns.map(centerOf), [...count.values()]);
  const members = Array.from({ length: REGIONS }, (_, g) =>
    towns.filter((_, i) => groups[i] === g).sort((a, b) => diagonal(centerOf(a)) - diagonal(centerOf(b))),
  ).filter((group) => group.length > 0);
  const mean = (group: Place[]) =>
    group.reduce((s, p) => s + diagonal(centerOf(p)), 0) / group.length;
  members.sort((a, b) => mean(a) - mean(b));

  const numbers = new Map<string, number[]>();
  members.forEach((group, tens) => {
    let next = (tens + 1) * 10 + 1;
    for (const place of group) {
      numbers.set(place.id, Array.from({ length: count.get(place)! }, () => next++));
    }
  });
  places
    .filter((p) => p.kind === 'special')
    .sort((a, b) => diagonal(centerOf(a)) - diagonal(centerOf(b)))
    .slice(0, SPECIAL_NUMBERS.length)
    .forEach((place, i) => numbers.set(place.id, [i + 1]));
  return places.map((p) => ({ ...p, numbers: numbers.get(p.id) ?? [] }));
}
