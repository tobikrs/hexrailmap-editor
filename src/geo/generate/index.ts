/**
 * Creates a game plan from geodata. Pure computation without network, browser or randomness: the same data
 * and settings give the same plan. Abroad is an area here and only becomes a border line in the finished
 * plan.
 */
import { withAbroadAsBorders, type Ground } from '../../core/abroad.ts';
import { replacePlan } from '../../core/commands.ts';
import { isDefaultDice, townNumbers } from '../../core/dice.ts';
import { landAreas } from '../../core/ferries.ts';
import type { EdgeKey, FieldKey, Point } from '../../core/hex.ts';
import { numberPlaces } from '../../core/numbering.ts';
import { canBuildOn, createPlan, inGame, isWater, type Plan, type Terrain } from '../../core/plan.ts';
import { SPECIAL_NUMBERS } from '../../core/rules.ts';
import { createBoard, groupFields, keyOf, type Board } from './board.ts';
import { buildCourses } from './courses.ts';
import { borderFields, domesticSettlements, mainCities } from './countries.ts';
import { chooseFerries } from './ferries.ts';
import { hillsOnBoard, measureRelief } from './hills.ts';
import {
  addSpecials,
  chooseDots,
  chooseSpecials,
  chooseTowns,
  findSpots,
  neighbourSpecials,
  promoteTowns,
  shareNumbers,
  toPlaces,
  type NumberedSpot,
  type Special,
  type Spot,
} from './places.ts';
import { buildRaster, cellAt, CELL, LAKE, OCEAN, type Raster } from './raster.ts';
import { fillRim } from './rim.ts';
import { layRivers, type Mouths } from './rivers.ts';
import type { GenerateOptions, GeoData } from './types.ts';
import { keepCoast, shapeCoast, type Coast, type CoastField } from './water.ts';

export interface Stats {
  landFields: number;
  waterFields: number;
  /** Share of fields whose water or land matches the majority of the real area; with a fixed coast 1. */
  coastMatch: number;
  /** Share of the water fields that according to the data are at least half water. */
  waterMatch: number;
  hillShare: number;
  hillGroups: number;
  largestHillGroup: number;
  rivers: string[];
  riverEdges: number;
  mouths: Mouths;
  towns: number;
  /** Assigned place numbers; more than `towns` if towns have several. */
  numbers: number;
  specials: number;
  /** Towns without a number. */
  dots: number;
  ferries: number;
  /** Places that can be reached neither over land nor by ferry. */
  unreachable: number;
}

export interface Generated {
  plan: Plan;
  stats: Stats;
  /** Notes for the user, such as why there are fewer places. */
  notes: string[];
}

/** Parts already fixed, for instance from a preview. They apply independently of the sliders. */
export interface Given {
  /**
   * Water and land per field including a margin of two fields; the waters of the map data then do not count.
   */
  coast?: readonly CoastField[];
  /** Wide rivers are always inland water. Otherwise the excerpt decides whether they belong to the sea. */
  riversInland?: boolean;
  /** Hills per field; on water and abroad they do not count. */
  hills?: readonly boolean[];
  /** River edges; at water and outside the plan they are dropped. */
  rivers?: Iterable<EdgeKey>;
}

export function generatePlan(data: GeoData, options: GenerateOptions, given: Given = {}): Generated {
  const { cols, rows, metersPerField } = data;
  const board = createBoard(cols, rows);
  const notes: string[] = [];
  const { raster, coast } = given.coast ? keepCoast(board, given.coast) : coastOf(board, data, given.riversInland);
  const { home, dice } = options;
  // No plan can carry more numbers than its dice give.
  const wanted = Math.min(options.numbers, townNumbers(dice).length);
  const countryOf = new Map(data.countries.flatMap(({ id, fields }) => fields.map((field) => [field, id] as const)));
  const country = board.center.map((_, f) => countryOf.get(keyOf(board, f)) ?? null);
  const others = home === null ? [] : data.countries.filter(({ id }) => !home.includes(id));
  /** Fields abroad including the map rim, provided they are land. */
  const abroad: ReadonlySet<FieldKey> = new Set(others.flatMap(({ fields }) => fields));
  const isAbroad = (f: number) => abroad.has(keyOf(board, f));
  const domestic = domesticSettlements(data, data.settlements, home);

  let hills: ReadonlySet<number> = new Set();
  if (given.hills) {
    hills = new Set(given.hills.flatMap((hill, f) => (hill ? [f] : [])));
  } else if (data.elevation && options.hillDensity > 0) {
    const relief = measureRelief(board, raster, data.elevation);
    hills = hillsOnBoard(board, relief, metersPerField, options.hillDensity);
  }
  const terrain = coast.terrain.map((t, f): Terrain =>
    isWater(t) ? t : hills.has(f) && !isAbroad(f) ? 'hill' : 'land',
  );
  /** Land field abroad: there is no play there. */
  const foreign = (f: number) => !isWater(terrain[f]) && isAbroad(f);
  const ground = terrain.map((t, f): Ground => (foreign(f) ? 'abroad' : t));

  const nearWater = (p: Point, distance: number): boolean => {
    const reach = Math.ceil(distance / CELL);
    const cell = cellAt(raster, p);
    if (cell < 0) return false;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        if (Math.hypot(dx, dy) > reach) continue;
        const kind = raster.water[cell + dy * raster.width + dx];
        if (kind === OCEAN || kind === LAKE) return true;
      }
    }
    return false;
  };
  const rivers = layRivers({
    board,
    terrain,
    courses: buildCourses(data.waterways),
    large: data.largeRivers,
    given: given.rivers,
    density: options.riverDensity,
    waterShare: coast.waterShare,
    country,
    nearWater,
  });

  let plan: Plan = withAbroadAsBorders(
    { ...createPlan(cols, rows), rivers: rivers.edges, ...(!isDefaultDice(dice) && { dice }) },
    ground,
    fillRim(cols, rows, ground, raster, abroad),
  );
  const buildable = (f: number) => canBuildOn(terrain[f]) && !foreign(f);
  const allSpots = findSpots(board, coast, domestic, buildable, metersPerField);
  if (options.ferries) {
    const worth = new Float64Array(board.size);
    for (const spot of allSpots) worth[spot.field] = Math.max(worth[spot.field]!, spot.value);
    plan = {
      ...plan,
      ferries: chooseFerries({
        board,
        coast,
        plan,
        buildable,
        lines: data.ferries,
        worth: (fields) => Math.max(0, ...fields.map((f) => worth[f]!)),
      }),
    };
  }

  const reachable = reachableFields(plan);
  const spots = findSpots(
    board,
    coast,
    domestic,
    (f) => reachable.has(f),
    metersPerField,
  );
  const isShore = (f: number) => board.near[f]!.some((n) => isWater(terrain[n]));
  // A ferry should also reach a place on the island.
  const { of: massOf } = groupFields(board, buildable);
  const mainland = largest(massOf);
  const islanders = new Map<number, Spot>();
  for (const spot of spots) {
    const mass = massOf[spot.field]!;
    if (mass !== mainland && !islanders.has(mass)) islanders.set(mass, spot);
  }
  const pickTowns = (taken: readonly Special[]) =>
    chooseTowns(board, spots, wanted, [...islanders.values()], taken);
  const share = (taken: readonly Special[]) => shareNumbers(pickTowns(taken), wanted);
  const total = (chosen: readonly NumberedSpot[]) => chosen.reduce((sum, town) => sum + town.count, 0);
  let specials: readonly Special[] = [];
  if (options.specials) {
    const atReach = (f: number) => reachable.has(f);
    if (home !== null) {
      // With a home country, the special destinations lead into the neighbouring countries, one at each
      // border.
      const borders = borderFields(board, data.countries, home, atReach, foreign, country);
      const cities =
        options.neighbours === 'cities' ? mainCities(data, data.settlements, borders.keys()) : null;
      specials = neighbourSpecials(
        board,
        borders,
        (id) => cities?.get(id) ?? { name: data.countries.find((c) => c.id === id)!.name, at: null },
        pickTowns([]).map((t) => t.field),
        SPECIAL_NUMBERS.length,
      );
    }
    specials = chooseSpecials(board, domestic, atReach, SPECIAL_NUMBERS.length, specials);
  }
  let towns = share(specials);
  if (options.specials) {
    specials = addSpecials(board, specials, spots, towns, isShore, SPECIAL_NUMBERS.length);
    // The substitute is border and harbour places with a number, but only without losing numbers.
    const isRim = (f: number) =>
      isShore(f) || board.near[f]!.length < 6 || board.near[f]!.some(foreign);
    const before = total(towns);
    specials = promoteTowns(
      board,
      specials,
      towns.filter((town) => town.count === 1 && isRim(town.field)),
      (more) => total(share(more)) >= before,
      SPECIAL_NUMBERS.length,
    );
    towns = share(specials);
  }
  const dots = options.dots ? pickDots() : [];
  const places = toPlaces(board, towns, specials, dots);
  const counts = new Map(places.map((place, i) => [place, towns[i]?.count ?? 1]));
  plan = { ...plan, places: numberPlaces(places, (place) => counts.get(place)!, dice) };
  // Counted on the plan: regions of 4, 8 or 10 cannot take every mix of cities.
  const numbers = plan.places.reduce((sum, p) => sum + (p.kind === 'town' ? p.numbers.length : 0), 0);
  // The same rules as in the editor, such as harbours at ferry ends without a place.
  plan = replacePlan(plan).apply(plan);

  if (numbers < wanted) {
    const reason =
      reachable.size < wanted * 5
        ? 'Auf dem Plan ist zu wenig zusammenhängendes Land für mehr Orte.'
        : 'Die Kartendaten nennen hier nicht mehr Orte.';
    notes.push(`Nur ${numbers} statt ${wanted} Nummern vergeben: ${reason}`);
  }
  if (!data.elevation && !given.hills && options.hillDensity > 0) {
    notes.push('Ohne Hügel, weil keine Höhendaten vorliegen.');
  }

  const land = terrain.filter((_, f) => buildable(f)).length;
  const wet = coast.terrain.map(isWater);
  const agree = (f: number) => wet[f] === coast.waterShare[f]! >= 0.5;
  const waterFields = wet.filter(Boolean).length;
  const groups = groupFields(board, (f) => hills.has(f)).groups.map((g) => g.length);
  return {
    plan,
    notes,
    stats: {
      landFields: land,
      waterFields,
      coastMatch: wet.filter((_, f) => agree(f)).length / board.size,
      waterMatch: waterFields ? wet.filter((w, f) => w && agree(f)).length / waterFields : 1,
      hillShare: land ? hills.size / land : 0,
      hillGroups: groups.length,
      largestHillGroup: Math.max(0, ...groups),
      rivers: rivers.names,
      riverEdges: rivers.edges.size,
      mouths: rivers.mouths,
      towns: towns.length,
      numbers,
      specials: specials.length,
      dots: dots.length,
      ferries: plan.ferries.length,
      unreachable: plan.places.filter(inGame).filter((p) => {
        const [col, row] = p.field.split(',').map(Number) as [number, number];
        return !reachable.has(row * cols + col);
      }).length,
    },
  };

  /** Towns besides the places. Foreign ones lie abroad, domestic ones on this side of the border. */
  function pickDots(): Special[] {
    const native = new Set(domestic);
    const others = data.settlements.filter((s) => !native.has(s));
    const taken = [...towns.map((t) => ({ name: t.settlement.name, field: t.field })), ...specials];
    const stops = new Set(plan.ferries.flatMap((f) => [f.from, f.to]));
    return chooseDots(
      board,
      allSpots,
      findSpots(board, coast, others, foreign, metersPerField),
      taken,
      metersPerField,
      (f) => !stops.has(keyOf(board, f)),
    );
  }

  /** All fields connected with the largest landmass over land and ferries. */
  function reachableFields(p: Plan): Set<number> {
    const { masses, joined } = landAreas(p);
    // The border cuts off whole landmasses: each lies either at home or abroad.
    const size = (m: readonly number[]) => (foreign(m[0]!) ? 0 : m.length);
    const main = masses.reduce((best, m, i) => (size(m) > size(masses[best]!) ? i : best), 0);
    return new Set(masses.flatMap((m, i) => (joined[i] === joined[main] ? m.filter((f) => !foreign(f)) : [])));
  }
}

/** Coast from the waters of the map data. */
function coastOf(board: Board, data: GeoData, riversInland = false): { raster: Raster; coast: Coast } {
  const raster = buildRaster(board.cols, board.rows, data.water);
  const inhabited = data.settlements
    .filter((s) => s.kind !== 'island' && s.kind !== 'neighbourhood')
    .map((s) => cellAt(raster, s.at))
    .filter((cell) => cell >= 0);
  return { raster, coast: shapeCoast(board, raster, inhabited, riversInland) };
}

/** Most frequent group number. */
function largest(groups: Int32Array): number {
  const count = new Map<number, number>();
  for (const g of groups) if (g >= 0) count.set(g, (count.get(g) ?? 0) + 1);
  return [...count].reduce((best, entry) => (entry[1] > best[1] ? entry : best), [-1, 0])[0];
}
