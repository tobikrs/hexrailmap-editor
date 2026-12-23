import { distance, fieldCenter, parseField, type Point } from './hex.ts';
import { numbersFor, type Place, type PlaceKind, type Plan } from './plan.ts';
import { TOWN_NUMBERS } from './rules.ts';

/** Kleinste freie Nummer oder `null`, wenn alle vergeben sind. */
export function nextNumber(plan: Plan, kind: PlaceKind): number | null {
  const used = new Set(plan.places.filter((p) => p.kind === kind).map((p) => p.number));
  return numbersFor(kind).find((n) => !used.has(n)) ?? null;
}

const centerOf = (place: Place): Point => {
  const { col, row } = parseField(place.field);
  return fieldCenter(col, row);
};

/** Rang von Nordwest nach Südost. */
const diagonal = (p: Point) => p.x + p.y;

/**
 * Teilt Punkte in `count` räumlich zusammenhängende, gleich große Gruppen (Unterschied höchstens 1):
 * k-Means, bei dem jede Gruppe nur begrenzt Plätze hat, danach Verbesserung durch Tausch.
 */
export function balancedGroups(points: readonly Point[], count: number): number[] {
  const order = points.map((_, i) => i).sort((a, b) => diagonal(points[a]!) - diagonal(points[b]!));
  const groups = new Array<number>(points.length).fill(0);
  order.forEach((index, rank) => (groups[index] = Math.floor((rank * count) / points.length)));

  const centers = () =>
    Array.from({ length: count }, (_, g) => {
      const own = points.filter((_, i) => groups[i] === g);
      const sum = own.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y }), { x: 0, y: 0 });
      return { x: sum.x / (own.length || 1), y: sum.y / (own.length || 1) };
    });
  const cost = (i: number, c: Point) => distance(points[i]!, c) ** 2;

  for (let round = 0; round < 60; round++) {
    const c = centers();
    let improved = false;
    for (let a = 0; a < points.length; a++) {
      for (let b = a + 1; b < points.length; b++) {
        const ga = groups[a]!;
        const gb = groups[b]!;
        if (ga === gb) continue;
        const gain = cost(a, c[ga]!) + cost(b, c[gb]!) - cost(a, c[gb]!) - cost(b, c[ga]!);
        if (gain > 1e-6) {
          groups[a] = gb;
          groups[b] = ga;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return groups;
}

/**
 * Nummeriert Orte nach Region: sechs Gruppen von Nordwest nach Südost bekommen die Zehnerstellen,
 * innerhalb der Gruppe läuft die Einerstelle ebenso. Bei mehr als 36 Orten bleiben die letzten ohne
 * Nummer. Sonderziele werden von links oben nach rechts unten gezählt.
 */
export function numberPlaces(places: readonly Place[]): Place[] {
  const towns = places.filter((p) => p.kind === 'town').slice(0, TOWN_NUMBERS.length);
  const points = towns.map(centerOf);
  const groups = balancedGroups(points, 6);
  const members = Array.from({ length: 6 }, (_, g) =>
    towns.filter((_, i) => groups[i] === g).sort((a, b) => diagonal(centerOf(a)) - diagonal(centerOf(b))),
  ).filter((group) => group.length > 0);
  const mean = (group: Place[]) =>
    group.reduce((s, p) => s + diagonal(centerOf(p)), 0) / group.length;
  members.sort((a, b) => mean(a) - mean(b));

  const numbers = new Map<string, number>();
  members.forEach((group, tens) =>
    group.forEach((place, ones) => numbers.set(place.id, (tens + 1) * 10 + ones + 1)),
  );
  places
    .filter((p) => p.kind === 'special')
    .sort((a, b) => diagonal(centerOf(a)) - diagonal(centerOf(b)))
    .slice(0, 6)
    .forEach((place, i) => numbers.set(place.id, i + 1));
  return places.map((p) => ({ ...p, number: numbers.get(p.id) ?? null }));
}
