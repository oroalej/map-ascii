/**
 * Where the tables of a street stand (index.ts): the room between its curb and the buildings behind it,
 * cut into the fronts of single places, each with rows of tables, parked motorcycles and perhaps a
 * grill. The city pack names the street; the room is read from the tile, once a tile, so a table is
 * where it is whoever looks and whichever tiles are there.
 */
import type { NightStreet } from '@atlas/shared';
import { flatAreasOf } from '../life/areas';
import { LifeLine } from '../life/geometry';
import { hashString, sample } from '../life/random';
import type { LifeTile } from '../life/simulate';
import { Plot } from '../raised/layout';
import { EXTENT, insidePolygon, metersPerUnit, tileToLngLat, type TilePoint } from '../raster/tile-space'; // prettier-ignore

export const FRONT = {
  /** How far apart the room is measured along the street, and how finely across it, m. */
  step: 1.5,
  fine: 0.5,
  /** People walk by between the curb and the first tables, and nothing leans on the wall, m. */
  walk: 2.1,
  wall: 0.5,
  /** The least room before a building that anything fits in, and how far out one is looked for, m. */
  least: 4,
  most: 13,
  /** How long the front of one place is, m, and what is left free between two. */
  long: [7, 18],
  apart: 1.6,
  /** So far from another street's curb it begins, m. */
  corner: 3,
} as const;
export const TABLE = {
  /** From one to the next along the street and across, m, and how far off its place one stands. */
  along: 2.8,
  across: 2.6,
  off: 0.22,
  /** So wide a way is left to the door, m. */
  aisle: 1.5,
} as const;
export const BIKES = {
  /** How much of a front they take, and how far apart they stand, m. */
  share: [0.28, 0.48],
  along: 0.95,
  /** The middle of one is so far from the curb, m. */
  across: 1.5,
  /** From there on a table stands behind them, m. */
  behind: 3.4,
} as const;
/** The shares of what a place is: one with a grill outside, a bar with music, or neither. */
const KINDS = { grill: 0.42, bar: 0.78 } as const;
const TAGS = { long: 1, kind: 2, opens: 3, bikes: 4, end: 5, off: 6, aside: 7 } as const;

export type Seat = { own: number; along: number; across: number };
export type Front = {
  own: number;
  street: NightStreet;
  kind: 'grill' | 'bar' | 'eatery';
  /** Along the street from the middle of its front; across is away from the curb. */
  plot: Plot;
  /** Half as long as it is, and from the curb to the wall, m. */
  half: number;
  deep: number;
  /** On how lively an evening it has tables out at all, 0-1. */
  opens: number;
  tables: readonly Seat[];
  bikes: readonly Seat[];
  /** Where the grill is, along and across. */
  grill?: readonly [number, number];
};

type Solid = { ring: readonly TilePoint[]; box: readonly [number, number, number, number]; built: boolean }; // prettier-ignore
type Station = { x: number; y: number; hx: number; hy: number; deep: number };

const boxOf = (points: readonly TilePoint[]) => {
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) {
    west = Math.min(west, x);
    north = Math.min(north, y);
    east = Math.max(east, x);
    south = Math.max(south, y);
  }
  return [west, north, east, south] as const;
};

/** Buildings, lots and water, and the ground of all other streets. */
function solidsOf({ life }: LifeTile, own: ReadonlySet<number>, unit: number): Solid[] {
  const { kinds, rings } = flatAreasOf(life);
  const solids: Solid[] = [];
  const add = (ring: TilePoint[], built: boolean) => solids.push({ ring, box: boxOf(ring), built });
  kinds.forEach((kind, n) => {
    if (kind !== 'blocked' && kind !== 'parking' && kind !== 'crossing') return;
    const outer = rings.polys[n]!,
      ring: TilePoint[] = [];
    for (let i = rings.rings[outer]!; i < rings.rings[outer + 1]!; i++)
      ring.push({ x: rings.coords[2 * i]!, y: rings.coords[2 * i + 1]! });
    if (ring.length > 2) add(ring, kind === 'blocked');
  });
  const { coords, starts, widths, lineIds } = life;
  life.kinds.forEach((kind, line) => {
    if (kind > LifeLine.roadMinor || own.has(lineIds?.[line] ?? -1)) return;
    const half = ((widths[line] || 6) / 2 + FRONT.corner) * unit;
    for (let i = starts[line]!; i < starts[line + 1]! - 1; i++) {
      const [ax, ay, bx, by] = [coords[2 * i]!, coords[2 * i + 1]!, coords[2 * i + 2]!, coords[2 * i + 3]!]; // prettier-ignore
      const long = Math.hypot(bx - ax, by - ay) || 1;
      const [ox, oy] = [(-(by - ay) / long) * half, ((bx - ax) / long) * half];
      add([{ x: ax + ox, y: ay + oy }, { x: bx + ox, y: by + oy }, { x: bx - ox, y: by - oy }, { x: ax - ox, y: ay - oy }], false); // prettier-ignore
    }
  });
  return solids;
}

/** How deep the room before the buildings is there, m; 0 where there is none, or no building. */
function deepAt(
  station: Omit<Station, 'deep'>,
  half: number,
  unit: number,
  solids: readonly Solid[],
) {
  // prettier-ignore
  const { x, y, hx, hy } = station;
  const far = (half + FRONT.most) * unit;
  const near = solids.filter(
    ({ box }) => box[0] < x + far && box[2] > x - far && box[1] < y + far && box[3] > y - far,
  );
  for (let off = 0; off <= FRONT.most; off += FRONT.fine) {
    const out = (half + off) * unit;
    const p = { x: x - hy * out, y: y + hx * out };
    const hit = near.find(
      ({ ring, box }) =>
        p.x > box[0] && p.x < box[2] && p.y > box[1] && p.y < box[3] && insidePolygon([ring], p),
    );
    // The wall is somewhere since the last look.
    if (hit) return hit.built ? Math.max(0, off - FRONT.fine) : 0;
  }
  return 0;
}

/** The fronts along a run of places with room before a building. */
function* cut(run: readonly Station[], seed: number): Generator<readonly Station[]> {
  const count = (meters: number) => Math.round(meters / FRONT.step);
  for (let from = 0, nth = 0; from < run.length; nth++) {
    const [least, most] = FRONT.long;
    let long = count(least + (most - least) * sample(seed, nth, TAGS.long));
    // What would be left over is too short for another one.
    if (run.length - from - long < count(least + FRONT.apart)) long = Math.min(run.length - from, count(most)); // prettier-ignore
    if (long >= count(least)) yield run.slice(from, from + long);
    from += long + count(FRONT.apart);
  }
}

/** What stands on one of them. */
function furnish(front: Omit<Front, 'tables' | 'bikes' | 'grill'>): Front {
  const { own, half, deep, kind } = front;
  const dice = (tag: number) => sample(own, 0, tag);
  const [least, most] = BIKES.share;
  // The motorcycles are at one end of it, and the tables at the other.
  const end = dice(TAGS.end) < 0.5 ? -1 : 1;
  const taken = 2 * half * (least + (most - least) * dice(TAGS.bikes));
  const bikes: Seat[] = [];
  for (let at = 0.5, i = 0; at < taken - 0.4; at += BIKES.along, i++)
    bikes.push({ own: own + i, along: end * (half - at), across: BIKES.across });
  const grill = kind === 'grill' ? ([-end * (half - 1), FRONT.walk + 0.7] as const) : undefined;
  const tables: Seat[] = [];
  const room = deep - FRONT.walk - FRONT.wall;
  const rows = Math.max(1, Math.floor(room / TABLE.across));
  const columns = Math.floor((2 * half) / TABLE.along);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const id = own + 100 + row * 32 + column;
      const off = (tag: number) => (sample(id, 0, tag) * 2 - 1) * TABLE.off;
      const along = (column + 0.5 - columns / 2) * TABLE.along;
      const across = FRONT.walk + (row + 0.5) * (room / rows);
      if (end * along > half - taken - 0.8 && across < BIKES.behind) continue;
      if (grill && Math.hypot(along - grill[0], across - grill[1]) < 2) continue;
      if (rows > 1 && Math.abs(along) < TABLE.aisle && row === rows - 1) continue;
      tables.push({ own: id, along: along + off(TAGS.off), across: across + off(TAGS.aside) });
    }
  return { ...front, tables, bikes, ...(grill && { grill }) };
}

/** Those that a front along a line may reach. */
function beside(line: number, life: LifeTile['life'], solids: readonly Solid[], unit: number) {
  const { coords, starts, widths } = life;
  const points = Array.from({ length: starts[line + 1]! - starts[line]! }, (_, i) => {
    const at = 2 * (starts[line]! + i);
    return { x: coords[at]!, y: coords[at + 1]! };
  });
  const [west, north, east, south] = boxOf(points);
  const far = ((widths[line] || 8) / 2 + FRONT.most) * unit;
  return solids.filter(
    ({ box }) =>
      box[0] < east + far && box[2] > west - far && box[1] < south + far && box[3] > north - far,
  );
}

/** All of the fronts in a tile; it can stop between any two places along a street. */
function* frontsIn(tile: LifeTile, streets: readonly NightStreet[]): Generator<void, Front[]> {
  const { life } = tile;
  const of = new Map(streets.flatMap((street) => street.roads.map((id) => [hashString(id), street] as const))); // prettier-ignore
  const lines = [...life.kinds.keys()].filter(
    (line) => of.has(life.lineIds?.[line] ?? -1) && !life.navigationOnly?.[line],
  );
  if (!lines.length) return [];
  const meters = metersPerUnit(tile.tile),
    unit = 1 / meters;
  const all = solidsOf(tile, new Set(of.keys()), unit);
  yield;
  const { coords, starts, widths, lineIds } = life;
  const fronts: Front[] = [];
  for (const line of lines) {
    const solids = beside(line, life, all, unit);
    for (const side of [1, -1] as const) {
      const street = of.get(lineIds![line]!)!;
      const half = (widths[line] || 8) / 2;
      let run: Station[] = [];
      const close = () => {
        if (run.length) {
          const first = tileToLngLat(tile.tile, run[0]!);
          const seed = hashString(
            `${lineIds![line]}/${side}/${first.map((v) => v.toFixed(5)).join()}`,
          );
          for (const one of cut(run, seed)) {
            const { x, y, hx, hy } = one[one.length >> 1]!;
            const middle = tileToLngLat(tile.tile, { x: x - hy * half * unit, y: y + hx * half * unit }); // prettier-ignore
            const own = Math.floor(sample(seed, one.indexOf(one[0]!) + run.indexOf(one[0]!), TAGS.off) * 0x40000000); // prettier-ignore
            const kinds = sample(own, 0, TAGS.kind);
            fronts.push(
              furnish({
                own,
                street,
                kind: kinds < KINDS.grill ? 'grill' : kinds < KINDS.bar ? 'bar' : 'eatery',
                plot: new Plot(middle, [hx, hy]),
                half: ((one.length - 1) * FRONT.step) / 2,
                deep: Math.min(...one.map(({ deep }) => deep)),
                opens: sample(own, 0, TAGS.opens),
              }),
            );
          }
        }
        run = [];
      };
      // Seen from the curb the buildings are always to the right.
      const ids = Array.from({ length: starts[line + 1]! - starts[line]! }, (_, i) =>
        side > 0 ? starts[line]! + i : starts[line + 1]! - 1 - i,
      );
      let ahead = 0;
      for (let i = 1; i < ids.length; i++) {
        const [a, b] = [ids[i - 1]!, ids[i]!];
        const [ax, ay] = [coords[2 * a]!, coords[2 * a + 1]!];
        const [dx, dy] = [coords[2 * b]! - ax, coords[2 * b + 1]! - ay];
        const long = Math.hypot(dx, dy);
        if (!long) continue;
        const [hx, hy] = [dx / long, dy / long];
        for (; ahead < long; ahead += FRONT.step * unit) {
          yield;
          const [x, y] = [ax + hx * ahead, ay + hy * ahead];
          const here = { x, y, hx, hy };
          // Another tile has the rest of the street.
          const deep = x >= 0 && y >= 0 && x < EXTENT && y < EXTENT ? deepAt(here, half, unit, solids) : 0; // prettier-ignore
          if (deep >= FRONT.least) run.push({ ...here, deep });
          else close();
        }
        ahead -= long;
      }
      close();
    }
  }
  yield;
  return fronts.filter((front, i) => !fronts.slice(0, i).some((other) => meet(front, other)));
}

/** Round a corner two of them may reach for the same ground. */
const meet = (a: Front, b: Front) =>
  Math.hypot(...b.plot.of(a.plot.at(0, a.deep / 2))) < Math.min(a.half, b.half);

type Known = {
  streets: readonly NightStreet[];
  fronts?: readonly Front[];
  /** What is left to do for them. */
  rest: Generator<void, readonly Front[]>;
};
const known = new WeakMap<LifeTile['life'], Known>();
/**
 * The fronts of a tile, once they are worked out: `left` says whether there is time for one more step
 * now, and the next call goes on from there.
 */
export function frontsOf(
  tile: LifeTile,
  streets: readonly NightStreet[],
  left: () => boolean = () => true,
): readonly Front[] | undefined {
  let one = known.get(tile.life);
  if (one?.streets !== streets)
    known.set(tile.life, (one = { streets, rest: frontsIn(tile, streets) }));
  while (!one.fronts && left()) {
    const { done, value } = one.rest.next();
    if (done) one.fronts = value;
  }
  return one.fronts;
}

/** Whether a place has its tables out on an evening of which that share of the tables is taken. */
export function isOut({ street: { heart }, plot, opens }: Front, share: number): boolean {
  if (share <= 0) return false;
  const of = !heart || Math.hypot(...plot.of(heart.at)) < heart.radius_m ? 1 : heart.elsewhere;
  // The last ones to open are the first to close; and none opens at once with all the others.
  return opens < of * Math.min(1, 0.25 * Math.min(1, share / 0.06) + 1.5 * share);
}
