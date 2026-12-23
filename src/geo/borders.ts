/** Ländergrenzen aus Natural Earth (Paket `world-atlas`) in Planmillimetern. */
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Point } from '../core/hex.ts';
import { fillRings, MARGIN, rasterSize } from './generate/raster.ts';
import type { Country } from './generate/types.ts';
import { frameRect, lonLatToWorld, projectionOf, toMm, type Frame } from './mercator.ts';

export type WorldAtlas = Topology<{ countries: GeometryCollection<{ name: string }> }>;

/** ISO-Ziffern zu ISO-Buchstaben; die deutschen Namen liefert `Intl.DisplayNames`. */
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
/** Gebiete ohne ISO-Ziffern in den Daten. */
const OTHER_NAMES: Record<string, string> = {
  Kosovo: 'Kosovo',
  'N. Cyprus': 'Nordzypern',
  Somaliland: 'Somaliland',
};

const display = new Intl.DisplayNames('de', { type: 'region' });

function germanName(id: string | undefined, name: string): string {
  const code = id && ALPHA2.get(id);
  return (code && display.of(code)) || OTHER_NAMES[name] || name;
}

/** Länder, deren Fläche den Planausschnitt berührt. Zeigt den faktischen Stand laut Natural Earth. */
export function countriesIn(atlas: WorldAtlas, frame: Frame): Country[] {
  const projection = projectionOf(frame);
  const rect = frameRect(frame);
  const a = toMm(projection, { x: rect.left, y: rect.top });
  const b = toMm(projection, { x: rect.right, y: rect.bottom });
  const worldMm = 1 / projection.worldPerMm;
  const middle = (a.x + b.x) / 2;
  const cells = rasterSize(frame.cols, frame.rows);

  const result: Country[] = [];
  for (const shape of feature(atlas, atlas.objects.countries).features) {
    const { geometry } = shape;
    if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) continue;
    const source = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    const polygons: Point[][][] = [];
    for (const rings of source) {
      const points = rings.map((ring) =>
        unwrap(ring).map(([lon, lat]) => toMm(projection, lonLatToWorld(lon, lat))),
      );
      const box = bounds(points[0] ?? []);
      // Jenseits der Datumsgrenze: auf die Seite des Plans holen.
      const shift = Math.round((middle - (box.left + box.right) / 2) / worldMm) * worldMm;
      // Auch Flächen im Rand des Rasters behalten: Dort schließen Nachbarländer an.
      const beside = box.right + shift < a.x - MARGIN || box.left + shift > b.x + MARGIN;
      if (beside || box.bottom < a.y - MARGIN || box.top > b.y + MARGIN) continue;
      polygons.push(
        shift ? points.map((ring) => ring.map((p) => ({ x: p.x + shift, y: p.y }))) : points,
      );
    }
    let present = false;
    for (const polygon of polygons) {
      fillRings(cells, polygon, (_, x, y) => {
        if (x >= a.x && x <= b.x && y >= a.y && y <= b.y) present = true;
      });
    }
    if (!present) continue;
    const id = shape.id === undefined ? undefined : String(shape.id).padStart(3, '0');
    const name = shape.properties.name;
    result.push({ id: id ?? name, name: germanName(id, name), polygons });
  }
  return result.sort((x, y) => x.name.localeCompare(y.name, 'de'));
}

/** Ringe über die Datumsgrenze springen von 180 auf -180 Grad; hier laufen sie durch. */
function unwrap(ring: readonly (readonly number[])[]): [number, number][] {
  let previous: number | null = null;
  return ring.map(([rawLon, lat]) => {
    let lon = rawLon!;
    if (previous !== null) lon += Math.round((previous - lon) / 360) * 360;
    previous = lon;
    return [lon, lat!];
  });
}

function bounds(points: readonly Point[]) {
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const p of points) {
    box.left = Math.min(box.left, p.x);
    box.right = Math.max(box.right, p.x);
    box.top = Math.min(box.top, p.y);
    box.bottom = Math.max(box.bottom, p.y);
  }
  return box;
}
