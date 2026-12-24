/** Country borders from Natural Earth (package `world-atlas`) in plan millimetres. */
import type { GeometryCollection, Topology } from 'topojson-specification';
import { fieldKey, inBoard, type FieldKey, type Point } from '../core/hex.ts';
import { inRim } from '../core/rim.ts';
import { fillRings, MARGIN, rasterSize } from './generate/raster.ts';
import type { Country } from './generate/types.ts';
import { CountryMap } from './live/countries.ts';
import type { Lands } from './live/lands.ts';
import { frameRect, projectionOf, toMm, type Frame, type Projection } from './mercator.ts';

export type WorldAtlas = Topology<{ countries: GeometryCollection<{ name: string }> }>;

/** ISO digits to ISO letters; `Intl.DisplayNames` delivers the German names. */
const ALPHA2 = new Map(
  (
    '004AF 008AL 010AQ 012DZ 016AS 020AD 024AO 028AG 031AZ 032AR 036AU 040AT 044BS 048BH 050BD 051AM ' +
    '052BB 056BE 060BM 064BT 068BO 070BA 072BW 076BR 084BZ 086IO 090SB 092VG 096BN 100BG 104MM 108BI ' +
    '112BY 116KH 120CM 124CA 132CV 136KY 140CF 144LK 148TD 152CL 156CN 158TW 170CO 174KM 178CG 180CD ' +
    '184CK 188CR 191HR 192CU 196CY 203CZ 204BJ 208DK 212DM 214DO 218EC 222SV 226GQ 231ET 232ER 233EE ' +
    '234FO 238FK 239GS 242FJ 246FI 248AX 250FR 258PF 260TF 262DJ 266GA 268GE 270GM 275PS 276DE 288GH ' +
    '296KI 300GR 304GL 308GD 316GU 320GT 324GN 328GY 332HT 334HM 336VA 340HN 344HK 348HU 352IS 356IN ' +
    '360ID 364IR 368IQ 372IE 376IL 380IT 384CI 388JM 392JP 398KZ 400JO 404KE 408KP 410KR 414KW 417KG ' +
    '418LA 422LB 426LS 428LV 430LR 434LY 438LI 440LT 442LU 446MO 450MG 454MW 458MY 462MV 466ML 470MT ' +
    '478MR 480MU 484MX 492MC 496MN 498MD 499ME 500MS 504MA 508MZ 512OM 516NA 520NR 524NP 528NL 531CW ' +
    '533AW 534SX 540NC 548VU 554NZ 558NI 562NE 566NG 570NU 574NF 578NO 580MP 583FM 584MH 585PW 586PK ' +
    '591PA 598PG 600PY 604PE 608PH 612PN 616PL 620PT 624GW 626TL 630PR 634QA 642RO 643RU 646RW 652BL ' +
    '654SH 659KN 660AI 662LC 663MF 666PM 670VC 674SM 678ST 682SA 686SN 688RS 690SC 694SL 702SG 703SK ' +
    '704VN 705SI 706SO 710ZA 716ZW 724ES 728SS 729SD 732EH 740SR 748SZ 752SE 756CH 760SY 762TJ 764TH ' +
    '768TG 772TK 776TO 780TT 784AE 788TN 792TR 795TM 796TC 798TV 800UG 804UA 807MK 818EG 826GB 831GG ' +
    '832JE 833IM 834TZ 840US 850VI 854BF 858UY 860UZ 862VE 876WF 882WS 887YE 894ZM'
  )
    .split(' ')
    .map((entry) => [entry.slice(0, 3), entry.slice(3)] as const),
);
/** Territories without ISO digits in the data. */
const OTHER_NAMES: Record<string, string> = {
  Kosovo: 'Kosovo',
  'N. Cyprus': 'Nordzypern',
  Somaliland: 'Somaliland',
};

const display = new Intl.DisplayNames('de', { type: 'region' });

function germanName(id: string, name: string): string {
  const code = ALPHA2.get(id);
  return (code && display.of(code)) || OTHER_NAMES[name] || name;
}

/** Display name of a country from the country areas. */
export const countryName = ({ id, name }: Lands['countries'][number]): string => germanName(id, name);

/**
 * Countries whose area touches the plan excerpt, plus without an area those to which fields off a coast would
 * otherwise belong. Shows the de facto state according to Natural Earth.
 */
export function countriesIn(lands: Lands, frame: Frame): Country[] {
  const projection = projectionOf(frame);
  const rect = frameRect(frame);
  const a = toMm(projection, { x: rect.left, y: rect.top });
  const b = toMm(projection, { x: rect.right, y: rect.bottom });
  const margin = MARGIN * projection.worldPerMm;
  const middle = (rect.left + rect.right) / 2;
  const cells = rasterSize(frame.cols, frame.rows);
  const fields = fieldsByCountry(lands, frame);

  const result: Country[] = [];
  for (const country of lands.countries) {
    const polygons: Point[][][] = [];
    for (const area of country.areas.map((i) => lands.areas[i]!)) {
      // Beyond the date line: bring over to the side of the plan.
      const shift = Math.round(middle - (area.left + area.right) / 2);
      // Also keep areas in the rim of the raster: neighbouring countries connect there.
      const beside = area.right + shift < rect.left - margin || area.left + shift > rect.right + margin;
      if (beside || area.bottom < rect.top - margin || area.top > rect.bottom + margin) continue;
      polygons.push(area.rings.map((ring) => pointsOf(ring, projection, shift)));
    }
    let present = false;
    for (const polygon of polygons) {
      fillRings(cells, polygon, (_, x, y) => {
        if (x >= a.x && x <= b.x && y >= a.y && y <= b.y) present = true;
      });
    }
    const own = fields.get(country.id) ?? [];
    // If two territories share the identifier, the fields are listed only with the first.
    fields.delete(country.id);
    if (!present && own.length === 0) continue;
    result.push({ id: country.id, name: countryName(country), polygons: present ? polygons : [], fields: own });
  }
  return result.sort((x, y) => x.name.localeCompare(y.name, 'de'));
}

/** All fields of the plan including the map rim by their country. */
function fieldsByCountry(lands: Lands, frame: Frame): Map<string, FieldKey[]> {
  const map = new CountryMap(projectionOf(frame), lands);
  const fields = new Map<string, FieldKey[]>();
  for (let row = -1; row <= frame.rows; row++) {
    for (let col = -1; col <= frame.cols; col++) {
      if (!inBoard(frame.cols, frame.rows, col, row) && !inRim(frame.cols, frame.rows, col, row)) continue;
      const id = map.at({ col, row });
      const own = fields.get(id);
      if (own) own.push(fieldKey(col, row));
      else fields.set(id, [fieldKey(col, row)]);
    }
  }
  return fields;
}

function pointsOf(ring: Float64Array, projection: Projection, shift: number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < ring.length; i += 2) points.push(toMm(projection, { x: ring[i]! + shift, y: ring[i + 1]! }));
  return points;
}
