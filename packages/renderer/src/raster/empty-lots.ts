/**
 * The empty lots between the houses, found in the tile worker: open ground along a street that nothing
 * on the map claims, as wide and deep as a lot. No map says which land lies idle, nor what is on it, so
 * all of it is an impression: how many of those places are one goes by the kind of quarter
 * (packages/shared/src/quarters.ts), and which, and what lies there, by where they are, so they are the
 * same on every visit.
 */
import type { Quarter } from '@atlas/shared';
import { cellHash } from '../glyphs/select';
import { ROAD_STRIDE } from './road-records';
import { buildingsNear, type NearBuildings } from './road-lines';
import type { DriveStreet } from './driveways';
import { WALK } from './tile-marks';
import { insidePolygon, type TilePoint } from './tile-space';

/** What an empty lot has besides its weeds: nothing, what a house left behind, or old trucks. */
export const LotKind = { grass: 0, rubble: 1, trucks: 2 } as const;
export type LotKind = (typeof LotKind)[keyof typeof LotKind];
/** How it is closed off to the street: not at all, by a wall of hollow blocks, or by a fence of wire. */
export const LotFront = { open: 0, wall: 1, wire: 2 } as const;

export const LOTS = {
  /** How wide they are along the street, m, and how deep. */
  wide: [9, 16],
  deep: [11, 20],
  /** How far they lie from the edge of the street, m: behind its walk. */
  back: WALK + 0.5,
  /** What else is to be this far from them, m. */
  room: 0.7,
  /** How far apart it is looked for the next, m. */
  step: 4,
  /** Those so near the edge of a tile, m, are left out: what lies beyond isn't known. */
  edge: 26,
  /** How many of the places that would do are one. */
  shares: {
    town: 0.32,
    waterside: 0.25,
    estate: 0.24,
    center: 0.12,
    country: 0,
  } as Readonly<Record<Quarter, number>>,
  /** And how many have each kind and front. */
  kinds: [0.55, 0.27, 0.18],
  fronts: [0.45, 0.33, 0.22],
} as const;

/** What a lot keeps off: an area, or a line and half as wide as it is, m. */
export type LotBar = { rings: readonly (readonly TilePoint[])[]; half?: number };
/** Half as wide as lines are, m, where the map doesn't say; any other line is no bar. */
const LINES: Readonly<Record<string, number>> = {
  ...{ path: 1, barrier: 0.4, rail: 3, water_stream: 2, water_river: 3 },
  ...{ road_major: 5, road_mid: 4, road_minor: 3 },
};
/** What the map has on the ground, but for buildings; and the drives from the houses, as records. */
export const lotBars = (
  features: readonly {
    feature: { type: number; properties: Record<string, unknown> };
    rings: LotBar['rings'];
  }[],
  drives: Float32Array | undefined,
): LotBar[] => [
  ...features.flatMap(({ feature: { type, properties }, rings }): LotBar[] => {
    const cls = typeof properties.class === 'string' ? properties.class : '';
    // A lot that nobody uses is where grass grows by itself.
    if (properties.wild === true && cls === 'grass') return [];
    if (type === 3) return /^(admin|place)/.test(cls) ? [] : [{ rings }];
    return type === 2 && cls in LINES ? [{ rings, half: LINES[cls]! }] : [];
  }),
  ...Array.from({ length: (drives?.length ?? 0) / ROAD_STRIDE }, (_, i) => {
    const [ax, ay, bx, by, half] = drives!.subarray(i * ROAD_STRIDE);
    return { rings: [[{ x: ax!, y: ay! }, { x: bx!, y: by! }]], half: half! }; // prettier-ignore
  }),
];

/** A lot: the middle of its front, the way from there to its back, half as wide and as deep, units. */
type Place = { at: TilePoint; dir: TilePoint; half: number; deep: number };

const inPlace = ({ at, dir }: Place, { x, y }: TilePoint) => ({
  x: (x - at.x) * dir.x + (y - at.y) * dir.y,
  y: (y - at.y) * dir.x - (x - at.x) * dir.y,
});
const outOf = ({ at, dir }: Place, x: number, y: number): TilePoint => ({
  x: at.x + dir.x * x - dir.y * y,
  y: at.y + dir.y * x + dir.x * y,
});

/** Whether a line from `a` to `b` comes into the box from `low` to `high`. */
function enters(a: TilePoint, b: TilePoint, low: TilePoint, high: TilePoint): boolean {
  let [from, to] = [0, 1];
  for (const axis of ['x', 'y'] as const) {
    const way = b[axis] - a[axis];
    if (!way) {
      if (a[axis] < low[axis] || a[axis] > high[axis]) return false;
      continue;
    }
    const [one, two] = [(low[axis] - a[axis]) / way, (high[axis] - a[axis]) / way];
    from = Math.max(from, Math.min(one, two));
    to = Math.min(to, Math.max(one, two));
    if (from > to) return false;
  }
  return true;
}

/** Whether any of it is within `room` of a place, units. */
function touches(place: Place, rings: LotBar['rings'], room: number, area: boolean): boolean {
  const low = { x: -room, y: -place.half - room },
    high = { x: place.deep + room, y: place.half + room };
  for (const ring of rings) {
    let was = inPlace(place, ring[area ? ring.length - 1 : 0]!);
    for (const p of ring) {
      const now = inPlace(place, p);
      if (enters(was, now, low, high)) return true;
      was = now;
    }
  }
  return area && insidePolygon(rings, outOf(place, place.deep / 2, 0));
}

/** How large the squares are, units, in which it is one or none: some 14 m. */
const CELL = 96;

const MOST = Math.max(...Object.values(LOTS.shares));

/** Which of some shares a die of 0–1 falls in. */
const pick = (shares: readonly number[], dice: number) => {
  let left = dice;
  const at = shares.findIndex((share) => (left -= share) < 0);
  return at < 0 ? shares.length - 1 : at;
};
const between = ([least, most]: readonly [number, number], dice: number) =>
  least + (most - least) * dice;

/**
 * Records as long as a street's (road-records.ts), for its vertex array: the middle of the front and of
 * the back, half as wide, m, the kind and the front (`LotKind`, `LotFront`), its own dice, 0–65535, how
 * deep it is, m, and nothing.
 */
export function emptyLots(
  streets: readonly DriveStreet[],
  buildings: NearBuildings,
  bars: readonly LotBar[],
  quarterOf: (at: TilePoint) => Quarter,
  unitMeters: number,
  extent: number,
): Float32Array | undefined {
  const m = 1 / unitMeters,
    edge = LOTS.edge * m,
    room = LOTS.room * m;
  // Lines by their pieces, so that a long one is only looked at where it is near.
  const halves = new Map<LotBar['rings'], number | undefined>();
  for (const { rings, half } of [...bars, ...streets.map(({ line, half }) => ({ rings: [line], half: half + WALK }))]) // prettier-ignore
    if (half === undefined) halves.set(rings, half);
    else for (const line of rings) for (let i = 1; i < line.length; i++) halves.set([[line[i - 1]!, line[i]!]], half); // prettier-ignore
  const barsNear = buildingsNear([...halves.keys()], unitMeters);
  let widest = 0;
  for (const half of halves.values()) widest = Math.max(widest, half ?? 0);
  const reach = widest * m + room;
  const taken: TilePoint[][] = [];
  const out: number[] = [];
  const free = (place: Place) => {
    const corners = [
      [0, -place.half],
      [0, place.half],
      [place.deep, place.half],
      [place.deep, -place.half],
    ].map(([x, y]) => outOf(place, x!, y!));
    for (const rings of buildings(corners, room)) if (touches(place, rings, room, true)) return;
    for (const rings of barsNear(corners, reach)) {
      const half = halves.get(rings);
      if (touches(place, rings, half === undefined ? room : half * m, half === undefined)) return;
    }
    if (taken.some((lot) => touches(place, [lot], room, true))) return;
    return corners;
  };
  for (const { line, half } of streets) {
    // How far into this stretch the next place to look at is.
    let next = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!,
        b = line[i]!;
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (!long) continue;
      const along = { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
      for (; next < long; next += LOTS.step * m) {
        const [x, y] = [a.x + along.x * next, a.y + along.y * next];
        for (const side of [1, -1]) {
          // The same whichever way the line was drawn, and wherever it was cut.
          const own = cellHash(Math.round(x / 8) + (side > 0 ? 4096 : 0), Math.round(y / 8));
          const dice = (from: number) => ((own >>> from) & 255) / 256;
          const dir = { x: -along.y * side, y: along.x * side };
          const back = (half + LOTS.back) * m;
          const place: Place = {
            at: { x: x + dir.x * back, y: y + dir.y * back },
            dir,
            half: (between(LOTS.wide, dice(0)) / 2) * m,
            deep: between(LOTS.deep, dice(8)) * m,
          };
          const heart = outOf(place, place.deep / 2, 0);
          if (Math.min(heart.x, heart.y) < edge || Math.max(heart.x, heart.y) > extent - edge)
            continue;
          // Where one place is none, one a step on isn't either.
          const near = cellHash(Math.floor(heart.x / CELL), Math.floor(heart.y / CELL));
          const luck = (near & 255) / 256;
          if (luck >= MOST || luck >= LOTS.shares[quarterOf(heart)]) continue;
          const corners = free(place);
          if (!corners) continue;
          taken.push(corners);
          const end = outOf(place, place.deep, 0);
          const more = cellHash(own & 0xffff, own >>> 16);
          const kind = pick(LOTS.kinds, (more & 255) / 256);
          const front = pick(LOTS.fronts, ((more >>> 8) & 255) / 256);
          out.push(place.at.x, place.at.y, end.x, end.y);
          out.push(place.half * unitMeters, kind, front);
          out.push(more >>> 16, place.deep * unitMeters, 0);
        }
      }
      next -= long;
    }
  }
  if (out.length % ROAD_STRIDE) throw new Error('A lot is not as long as a road record');
  return out.length ? Float32Array.from(out) : undefined;
}
