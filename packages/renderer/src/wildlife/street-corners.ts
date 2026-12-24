/**
 * The corners of the streets, where the wind turns round a block and dry leaves go round with it
 * (leaf-whirls.ts): where the curbs of two streets meet, or those of one that bends sharply; and the
 * way along a street from there. A tile's are found once, by the points its streets share.
 */
import { DEFAULT_ROAD_WIDTH_M } from '@atlas/shared';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { EXTENT, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { Meters } from './drift-curbs';
import type { LngLat } from './scene';

const CORNER = {
  /** How far apart, degrees, two streets run that have a corner between them. */
  between: [40, 150],
  /** A street goes on in one that runs its way, give or take so much (the cosine of 40 degrees). */
  on: 0.766,
} as const;
const [NARROW, FLAT] = CORNER.between.map((degrees) => (degrees * Math.PI) / 180) as [
  number,
  number,
];

/** One end of a street at a crossing: which of its points that is, and how it goes on from there. */
type Arm = { line: number; point: number; out: 1 | -1; way: Meters; half: number };
/** Where streets meet, m from the corner of their tile, east and south. */
type Crossing = { x: number; y: number; arms: Arm[] };
export type Corner = {
  /** Where its two curbs meet, and the middle of the crossing before it. */
  at: LngLat;
  middle: LngLat;
  /** Along either of its curbs, away from it: which way that runs, and which way is off the street. */
  curbs: readonly { way: Meters; out: Meters }[];
  /** The streets that leave the crossing: which way they do. */
  streets: readonly { way: Meters; from: () => Street }[];
};
/** The middle of a street from a crossing on, m east and south of that, and how wide it is to either side. */
export type Street = { points: readonly Meters[]; half: number };

/** How far along it a street is followed, m. */
const FOLLOWED = 30;

const known = new WeakMap<LifeGeometry, readonly Corner[]>();
/** Whether a tile's have been looked for. */
export const cornersKnown = ({ life }: LifeTile) => known.has(life);
export function cornersOf(one: LifeTile): readonly Corner[] {
  let corners = known.get(one.life);
  if (!corners) known.set(one.life, (corners = found(one)));
  return corners;
}

function found({ tile, life }: LifeTile): Corner[] {
  const scale = metersPerUnit(tile);
  const crossings = new Map<string, Crossing>();
  const keyOf = (v: number) => `${life.coords[2 * v]}/${life.coords[2 * v + 1]}`;
  life.kinds.forEach((kind, line) => {
    if (kind > LifeLine.roadMinor) return;
    const [first, end] = [life.starts[line]!, life.starts[line + 1]!];
    const half = (life.widths[line] || DEFAULT_ROAD_WIDTH_M) / 2;
    for (let point = first; point < end; point++) {
      const [x, y] = [life.coords[2 * point]! * scale, life.coords[2 * point + 1]! * scale];
      const key = keyOf(point);
      let crossing = crossings.get(key);
      if (!crossing) crossings.set(key, (crossing = { x, y, arms: [] }));
      for (const out of [-1, 1] as const) {
        const next = point + out;
        if (next < first || next >= end) continue;
        const [dx, dy] = [
          life.coords[2 * next]! * scale - x,
          life.coords[2 * next + 1]! * scale - y,
        ];
        const long = Math.sqrt(dx * dx + dy * dy);
        if (long) crossing.arms.push({ line, point, out, way: [dx / long, dy / long], half });
      }
    }
  });

  /** A street from a crossing on, over from one line to the next as long as it runs on. */
  const streetFrom = ({ x, y }: Crossing, arm: Arm): Street => {
    const points: Meters[] = [[0, 0]];
    let { line, point, out, way, half } = arm,
      far = 0;
    while (far < FOLLOWED) {
      const next = point + out;
      if (next < life.starts[line]! || next >= life.starts[line + 1]!) {
        const on = crossings
          .get(keyOf(point))!
          .arms.filter((arm) => arm.line !== line && turned(arm.way, way) > CORNER.on)
          .sort((a, b) => turned(b.way, way) - turned(a.way, way))[0];
        if (!on) break;
        ({ line, point, out } = on);
        half = Math.min(half, on.half);
        continue;
      }
      const [px, py] = points.at(-1)!;
      const to: Meters = [
        life.coords[2 * next]! * scale - x,
        life.coords[2 * next + 1]! * scale - y,
      ];
      const long = Math.sqrt((to[0] - px) ** 2 + (to[1] - py) ** 2);
      point = next;
      if (!long) continue;
      way = [(to[0] - px) / long, (to[1] - py) / long];
      far += long;
      points.push(to);
    }
    return { points, half };
  };

  const corners: Corner[] = [];
  const lngLat = (x: number, y: number) => tileToLngLat(tile, { x: x / scale, y: y / scale });
  for (const crossing of crossings.values()) {
    const { x, y, arms } = crossing;
    // The next tile has what is beyond its border.
    if (arms.length < 2 || Math.min(x, y) < 0 || Math.max(x, y) >= EXTENT * scale) continue;
    const round = [...arms].sort((a, b) => bearing(a.way) - bearing(b.way));
    let streets: Corner['streets'] | undefined;
    round.forEach((a, i) => {
      const b = round[(i + 1) % round.length]!;
      let between = bearing(b.way) - bearing(a.way);
      if (between <= 0) between += 2 * Math.PI;
      if (a === b || between < NARROW || between > FLAT) return;
      streets ??= arms.map((arm) => ({ way: arm.way, from: () => streetFrom(crossing, arm) }));
      const sin = Math.sin(between);
      corners.push({
        at: lngLat(
          x + (a.way[0] * b.half + b.way[0] * a.half) / sin,
          y + (a.way[1] * b.half + b.way[1] * a.half) / sin,
        ),
        middle: lngLat(x, y),
        // From the one to the other is clockwise here, with south down.
        curbs: [
          { way: a.way, out: [-a.way[1], a.way[0]] },
          { way: b.way, out: [b.way[1], -b.way[0]] },
        ],
        streets,
      });
    });
  }
  return corners;
}

const bearing = ([east, south]: Meters) => Math.atan2(south, east);
const turned = (a: Meters, b: Meters) => a[0] * b[0] + a[1] * b[1];
