// Creates tests/fixtures/beispiel.dampfross.json. Usage: node scripts/beispielplan.ts
import { writeFileSync } from 'node:fs';
import {
  addFerry,
  addNumber,
  addPlace,
  renumberPlaces,
  replacePlan,
  setRivers,
  type Command,
} from '../src/core/commands.ts';
import { withAbroadAsBorders, type Ground } from '../src/core/abroad.ts';
import { serializePlan } from '../src/core/file.ts';
import {
  distance,
  edgeBetween,
  edgeNet,
  fieldCenter,
  fieldKey,
  netPath,
  vertexFields,
  vertexPoint,
  type VertexKey,
} from '../src/core/hex.ts';
import { nextNumber } from '../src/core/numbering.ts';
import { canCarryRiver, createPlan, type Plan } from '../src/core/plan.ts';

// F flat land, H hill, M sea, S lake, A abroad (becomes a border)
const MAP = `
MMMMMMMMMMMMMMMMMMMMMMMMMMMFFFFF
MMMMMMMMMMMMMMMMMMMMMMMMMFFFFFFF
MMMMFFMMMMMMMMFFMMMMMMMMFFFFFFFF
MMMFFHFMMMMMMFFFFMMMMMFFFFFFFFFF
MMMMFFFMMMMMFFFFFFFFFFFFFFFFFFFF
MMMMFFFMMMFFFFFFFFFFFFFFFFFFFFFF
MMMMMMMMMMFFFFFFFFFFFFFFFFSSFFFF
MMMMMMMMFFFFFFFFFFFFFFFFFSSSFFFF
MMMMMMFFFFFFFFHFFFFFFFFFFFSSFFFF
MMMMFFFFFFFHHHHHFFFFFFFFFFFFFFFF
MMMFFFFFFFFFHHHFFFFFHHHFFFFFFFFF
MMFFFFFFFFFHHFFFFFFHHHHHFFFFFFFF
MFFFFHFFFFFHFFFFFFFFFHHHHFFFFFFF
FFFFFHHFFFFFFFFFFFFFFHHHHFFFFFAA
FFFFHHHHFFFFFFFFFFFFFHHHHFFFFFAA
FFFFHHFFFFFFFFFFFFFFFFFFFFFFFAAA
FFFFFFFFFFFFFFFSSFFFFFFFFFFFFAAA
FFFFFFFFFFFFFFFFSFFFFFHFFFFFAAAA
FFFFFFFFHHHFFFFFSFFFHHHHHFFFFAAA
FFFFFFHHHHHHFFFFFFHHHHHHHHFFAAAA
FFFFFHHHHHHHHFHHFFHHHHHHHHHHAAAA
FFFHHHHHHHHHHHHHHHHHHHHHHHHHHAAA
HHHHHHHHHHHHHHHHHHHHHHHHHHHHAAAA
HHHHHHHHHHHHHHHHHHHHHHHHHHHHAAAA
`.trim().split('\n');

const LETTERS: Record<string, Ground> = { F: 'land', H: 'hill', M: 'sea', S: 'lake', A: 'abroad' };

const TOWNS: [number, number, string][] = [
  [5, 5, 'Süderoog'], [14, 4, 'Brünsbek'], [17, 6, 'Großenhude'], [23, 4, 'Warnitz'],
  [27, 1, 'Kap Arholm'], [30, 4, 'Østerby'], [11, 7, 'Neuhaven'], [8, 7, 'Cuxmünde'],
  [5, 10, 'Emsfähr'], [2, 12, 'Leegden'], [13, 7, 'Heiderade'], [19, 9, 'Bad Lünestein'],
  [22, 7, 'Güstrin'], [29, 6, 'Seehausen'], [24, 9, 'Mölnau'],
  [8, 11, 'Osterburg'], [5, 14, 'Teutberg'], [3, 16, 'Münsterwald'], [11, 12, 'Celle an der Aue'],
  [14, 13, 'Braunfels'], [18, 12, 'Magdheim'], [24, 12, 'Hoher Fläming'],
  [27, 12, 'Cottbrück'], [8, 16, 'Paderstedt'], [11, 16, 'Göttenau'],
  [18, 18, 'Hällestadt'], [21, 17, 'Leipnitz'], [26, 16, 'Görlau'], [4, 20, 'Siegtal'],
  [9, 20, 'Kässelbach'], [15, 20, 'Eisenrode'], [21, 21, 'Chemlitz'], [26, 20, 'Bautz'],
];
/** Further numbers of large cities. */
const EXTRA = ['Magdheim', 'Magdheim', 'Großenhude'];
const SPECIALS: [number, number, string][] = [
  [31, 1, 'Skagenhafen'], [30, 11, 'Ostgrenze'], [0, 14, 'Amstelveen'], [0, 20, 'Köln'],
  [12, 23, 'Frankfurt'], [26, 23, 'Prag'],
];
// Waypoints as fields; drawn to the nearest vertex. `true`: nearest vertex on water (mouth).
const RIVERS: [number, number, boolean?][][] = [
  [[12, 22], [11, 18], [12, 14], [9, 11], [8, 8, true]],
  [[7, 18], [9, 16], [12, 14]],
  [[19, 23], [19, 19], [17, 14], [18, 10], [19, 6], [19, 5, true]],
  [[27, 18], [24, 16], [17, 14]],
  [[31, 11], [28, 8, true]],
  [[17, 19], [15, 17, true]],
];

let plan: Plan = replacePlan(
  withAbroadAsBorders(
    { ...createPlan(32, 24, { title: 'Nordmark und Harzvorland' }), sources: ['Erfundene Beispielkarte'] },
    MAP.flatMap((row) => [...row].map((c) => LETTERS[c]!)),
    new Map(),
  ),
).apply(createPlan(3, 3));

function run(command: Command): void {
  const next = command.apply(plan);
  if (next === plan) throw new Error(`Ohne Wirkung: ${command.label}`);
  plan = next;
}

const net = edgeNet(32, 24, (a, b) => {
  const dry = (f: { col: number; row: number }) => !'MS'.includes(MAP[f.row]![f.col]!);
  return dry(a) && dry(b);
});
for (const stops of RIVERS) {
  const corners = stops.map(([col, row, mouth]): VertexKey => {
    const c = fieldCenter(col, row);
    const wet = (v: VertexKey) => vertexFields(v).some((f) => 'MS'.includes(MAP[f.row]?.[f.col] ?? '-'));
    const away = (v: VertexKey) => distance(vertexPoint(v), { x: c.x - 3, y: c.y - 6 });
    return [...net.keys()].filter((v) => !mouth || wet(v)).sort((a, b) => away(a) - away(b))[0]!;
  });
  const edges: string[] = [];
  corners.slice(1).forEach((to, i) => {
    const path = netPath(net, corners[i]!, to, (a, b) => (plan.rivers.has(edgeBetween(a, b)) ? 0.4 : 1));
    if (!path) throw new Error('Kein Flussweg');
    path.slice(1).forEach((v, j) => edges.push(edgeBetween(path[j]!, v)));
  });
  run(setRivers(edges.filter((e) => canCarryRiver(plan, e)), true));
}
for (const [kind, list] of [['town', TOWNS], ['special', SPECIALS]] as const) {
  for (const [col, row, name] of list) run(addPlace(fieldKey(col, row), kind, name));
}
for (const name of EXTRA) {
  run(addNumber(plan.places.find((p) => p.name === name)!.id, nextNumber(plan, 'town')!));
}
run(renumberPlaces());
run(addFerry('5,5', '8,7')); // Island to the mainland, two places
run(addFerry('16,3', '22,3')); // two harbour fields
writeFileSync(new URL('../tests/fixtures/beispiel.dampfross.json', import.meta.url), serializePlan(plan));
console.log(`${plan.places.length} Orte, ${plan.rivers.size} Flusskanten, ${plan.ferries.length} Fähren`);
