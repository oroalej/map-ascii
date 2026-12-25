/**
 * Where families stand at New Year: on open ground beside the streets that homes are on, never in the
 * traffic, and here and there on a plaza. Worked out once for each tile, from its streets and from
 * what stands there.
 */
import { flatAreasOf } from '../../life/areas';
import { LifeLine, type LifeGeometry } from '../../life/geometry';
import { sample } from '../../life/random';
import type { LifeTile } from '../../life/simulate';
import { EXTENT, metersPerUnit, tileToLngLat } from '../../raster/tile-space';
import { placeOf } from './ground';

export type Site = {
  /** Its middle over the ground (ground.ts). */
  x: number;
  y: number;
  /** The way the street runs there, and the way to the house, radians clockwise from facing right. */
  along: number;
  away: number;
  seed: number;
  /** A place where more people watch what only a community may let off. */
  shared: boolean;
  plaza: boolean;
  /** How late in the evening they come out, 0-1. */
  late: number;
};

/** One in so many m of a street, or as far apart on a plaza. */
const APART = 34,
  ON_PLAZA = 20;
/** How much room a family needs round its middle, and how far from the carriageway it may be, m. */
const ROOM = 3,
  BESIDE = [3.4, 4.6, 6, 7.6];
/** There is no more than one in a square of so many m. */
const SQUARE = 16;
/** A home is within so many m, or nobody comes out there. */
const HOME = 15;
/** How many of them are a community's, on a street and on a plaza. */
const SHARED = [0.13, 0.16] as const;
/** No tile has more than this. */
const MOST = 900;
/** What stands on the ground is looked up by squares of so many m. */
const BIN = 24;
/** So many areas or stretches of a street are looked at in one go. */
const SOME = 60;
/** A street as wide as nobody says, m. */
const WIDTH = 6;

/** What is known of a tile, and the search for the rest of it. */
type Known = { sites: Site[]; rest: Iterator<unknown> | undefined };
const known = new WeakMap<LifeGeometry, Known>();
/** Those of a tile that have been found, looking for more until `late` says so (`performance.now`). */
export function sitesOf(tile: LifeTile, late: number): readonly Site[] {
  let mine = known.get(tile.life);
  if (!mine) {
    const sites: Site[] = [];
    known.set(tile.life, (mine = { sites, rest: search(tile, sites) }));
  }
  while (mine.rest && performance.now() < late) if (mine.rest.next().done) mine.rest = undefined;
  return mine.sites;
}

/** What a tile has on its ground, in m from its corner. */
class Obstacles {
  private readonly bins = new Map<number, number[]>();
  private readonly boxes: Float64Array;
  private readonly flat: ReturnType<typeof flatAreasOf>;

  constructor(
    life: LifeGeometry,
    private readonly meters: number,
  ) {
    this.flat = flatAreasOf(life);
    this.boxes = new Float64Array(this.flat.kinds.length * 4);
  }

  /** Sorts out where each of them is, some at a time. */
  *sort() {
    const { meters, flat } = this;
    const { kinds, rings } = flat;
    for (let i = 0; i < kinds.length; i++) {
      if (i % SOME === 0) yield;
      const kind = kinds[i];
      if (kind !== 'blocked' && kind !== 'carriageway' && kind !== 'parking') continue;
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let p = rings.rings[rings.polys[i]!]!; p < rings.rings[rings.polys[i + 1]!]!; p++) {
        const [x, y] = [rings.coords[2 * p]! * meters, rings.coords[2 * p + 1]! * meters];
        [left, right] = [Math.min(left, x), Math.max(right, x)];
        [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
      }
      if (left > right) continue;
      this.boxes.set([left, top, right, bottom], i * 4);
      for (let row = Math.floor(top / BIN); row <= bottom / BIN; row++)
        for (let col = Math.floor(left / BIN); col <= right / BIN; col++) {
          const key = col * 4096 + row;
          const bin = this.bins.get(key);
          if (bin) bin.push(i);
          else this.bins.set(key, [i]);
        }
    }
  }

  private near(x: number, y: number) {
    return this.bins.get(Math.floor(x / BIN) * 4096 + Math.floor(y / BIN)) ?? [];
  }
  private covers(i: number, x: number, y: number) {
    const { boxes, meters } = this;
    if (x < boxes[i * 4]! || y < boxes[i * 4 + 1]! || x > boxes[i * 4 + 2]! || y > boxes[i * 4 + 3]!) return false; // prettier-ignore
    const { coords, rings, polys } = this.flat.rings;
    const [px, py] = [x / meters, y / meters];
    let within = false;
    for (let r = polys[i]!; r < polys[i + 1]!; r++)
      for (let p = rings[r]!, q = rings[r + 1]! - 1; p < rings[r + 1]!; q = p++) {
        const [ay, by] = [coords[2 * p + 1]!, coords[2 * q + 1]!];
        if (ay > py === by > py) continue;
        if (px < ((coords[2 * q]! - coords[2 * p]!) * (py - ay)) / (by - ay) + coords[2 * p]!)
          within = !within;
      }
    return within;
  }
  /** Whether nothing is on a place, nor so many m round it. */
  free(x: number, y: number, room: number) {
    for (let i = 0; i < 9; i++) {
      const [px, py] = i ? [x + Math.cos(i * 0.7854) * room, y + Math.sin(i * 0.7854) * room] : [x, y]; // prettier-ignore
      if (this.near(px, py).some((one) => this.covers(one, px, py))) return false;
    }
    return true;
  }
  /** Whether there is a home about. */
  homes(x: number, y: number) {
    const { boxes } = this;
    const { kinds, wet } = this.flat;
    for (const [dx, dy] of [
      [0, 0],
      [HOME, 0],
      [-HOME, 0],
      [0, HOME],
      [0, -HOME],
    ] as const)
      // prettier-ignore
      for (const i of this.near(x + dx, y + dy)) {
        const out = Math.hypot(
          Math.max(0, boxes[i * 4]! - x, x - boxes[i * 4 + 2]!),
          Math.max(0, boxes[i * 4 + 1]! - y, y - boxes[i * 4 + 3]!),
        );
        if (out < HOME && kinds[i] === 'blocked' && !wet[i]) return true;
      }
    return false;
  }
}

function* search({ tile, life }: LifeTile, sites: Site[]) {
  const meters = metersPerUnit(tile);
  const obstacles = new Obstacles(life, meters);
  yield* obstacles.sort();
  const side = EXTENT * meters;
  /** Nobody stands where others do. */
  const taken = new Set<number>();
  const add = (x: number, y: number, along: number, away: number, plaza: boolean) => {
    const key = Math.floor(x / SQUARE) * 65536 + Math.floor(y / SQUARE);
    if (x < 0 || y < 0 || x >= side || y >= side || taken.has(key)) return false;
    if (!obstacles.free(x, y, ROOM)) return false;
    taken.add(key);
    const [px, py] = placeOf(tileToLngLat(tile, { x: x / meters, y: y / meters }));
    // The same from whichever tile it is found, near enough.
    const seed = (Math.floor(px / 20) * 7919 + Math.floor(py / 20)) & 0xfffffff;
    const shared = sample(seed, 0, 311) < SHARED[plaza ? 1 : 0];
    sites.push({ x: px, y: py, along, away, seed, shared, plaza, late: sample(seed, 0, 324) });
    return true;
  };

  const { coords, starts, kinds, widths, lineIds, peddlerStreetIds } = life;
  const streets = peddlerStreetIds && new Set(peddlerStreetIds);
  for (let line = 0; line < kinds.length && sites.length < MOST; line++) {
    const kind = kinds[line];
    const points: (readonly [number, number])[] = [];
    if (kind !== LifeLine.roadMinor && kind !== LifeLine.roadMid && kind !== LifeLine.plaza) continue; // prettier-ignore
    if (kind !== LifeLine.plaza && streets && !streets.has(lineIds?.[line] ?? 0)) continue;
    for (let i = starts[line]!; i < starts[line + 1]!; i++)
      points.push([coords[2 * i]! * meters, coords[2 * i + 1]! * meters]);
    if (kind === LifeLine.plaza) {
      onPlaza(points, line, (x, y, away) => add(x, y, away + Math.PI / 2, away, true));
      continue;
    }
    const half = (widths[line] || WIDTH) / 2;
    let next = APART * sample(line, starts[line]!, 312);
    for (let i = 1, gone = 0; i < points.length; i++) {
      const [[ax, ay], [bx, by]] = [points[i - 1]!, points[i]!];
      const long = Math.hypot(bx - ax, by - ay);
      const along = Math.atan2(by - ay, bx - ax);
      for (; next < gone + long; next += APART) {
        yield;
        const at = next - gone;
        const [x, y] = [ax + Math.cos(along) * at, ay + Math.sin(along) * at];
        const first = sample(line * 512 + Math.round(next), 0, 313) < 0.5 ? 1 : -1;
        // One side of the street or the other, wherever there is room.
        [first, -first].some((left) => {
          const away = along + (left * Math.PI) / 2;
          return BESIDE.some((beside) => {
            const [sx, sy] = [x + Math.cos(away) * (half + beside), y + Math.sin(away) * (half + beside)]; // prettier-ignore
            return obstacles.homes(sx, sy) && add(sx, sy, along, away, false);
          });
        });
      }
      gone += long;
    }
  }
}

/** Places on a plaza, on a loose grid; everybody faces its middle. */
function onPlaza(
  ring: readonly (readonly [number, number])[],
  own: number,
  add: (x: number, y: number, away: number) => void,
) {
  if (ring.length < 4) return;
  const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; // prettier-ignore
  const inside = (x: number, y: number) =>
    ring.reduce((within, [ax, ay], i) => {
      const [bx, by] = ring[(i || ring.length) - 1]!;
      return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !within : within;
    }, false);
  for (let row = 0; top + row * ON_PLAZA < bottom; row++)
    for (let col = 0; left + col * ON_PLAZA < right; col++) {
      const at = row * 211 + col + own * 17;
      const x = left + (col + 0.2 + 0.6 * sample(at, 0, 314)) * ON_PLAZA;
      const y = top + (row + 0.2 + 0.6 * sample(at, 1, 314)) * ON_PLAZA;
      if (inside(x, y)) add(x, y, Math.atan2(y - (top + bottom) / 2, x - (left + right) / 2));
    }
}
