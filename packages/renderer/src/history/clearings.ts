/**
 * Where the scenes and the everyday life of a year play on the ground (`HistoryScene`,
 * `HistoryLife`). Trees cover whoever is under them, so the made-up ones of the countryside (era.ts)
 * keep off these places. They follow from the acts, which come with the city's history anyway.
 */
import {
  stopFor,
  type CityHistory,
  type HistoryPosition,
  type SceneAct,
  type SceneActKind,
  type TileAddress,
} from '@atlas/shared';
import { EXTENT, lngLatToTile, type TilePoint } from '../raster/tile-space';
import { inSky } from '../scenes/when';

/** Free ground beside whatever stands or passes there, m: what a crown at its edge hangs over it. */
const SIDE = 6;
/** What is over the ground or all over it, and trees themselves. */
const ELSEWHERE: ReadonlySet<SceneActKind> = new Set(['bunting', 'doves', 'flood', 'lights', 'planes', 'quake', 'rockets', 'shower', 'storm', 'trees']); // prettier-ignore
/** Lists of places that are each for themselves, not a line. */
const SPOTS: ReadonlySet<string> = new Set(['spots', 'shooters', 'targets']);

/** All that is within `wide` of the line between two places, which may be the same. */
export type Clearing = { a: TilePoint; b: TilePoint; wide: number };

/** The middle of the box round some points. */
export const centerOf = (points: readonly TilePoint[]): TilePoint => {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

const isPlace = (value: unknown): value is HistoryPosition =>
  Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'number');

const WORLD: TileAddress = { z: 0, x: 0, y: 0 };
const inWorld = ([lng, lat]: HistoryPosition) => lngLatToTile(WORLD, lng, lat);

/** The clearings of an act, or of a part of one, in the units of the world's one tile. */
function clearingsIn(part: object, perMeter: number): Clearing[] {
  const { radius = 0, width = 0 } = part as { radius?: number; width?: number };
  const round = (at: TilePoint, far: number) => ({ a: at, b: at, wide: far + SIDE * perMeter });
  return Object.entries(part).flatMap(([key, value]: [string, unknown]): Clearing[] => {
    // Nobody is where they look.
    if (key === 'faces' || typeof value !== 'object' || !value) return [];
    if (isPlace(value)) return [round(inWorld(value), radius * perMeter)];
    if (!Array.isArray(value) || !value.every(isPlace)) return clearingsIn(value, perMeter);
    const places = value.map(inWorld);
    if (SPOTS.has(key)) return places.map((at) => round(at, 0));
    if (key === 'ring') {
      // A crowd that keeps inside an outline is round a place as well.
      if ('at' in part) return [];
      const middle = centerOf(places);
      return [round(middle, Math.max(...places.map((p) => Math.hypot(p.x - middle.x, p.y - middle.y))))]; // prettier-ignore
    }
    const wide = (width / 2 + SIDE) * perMeter;
    return places.slice(1).map((b, i) => ({ a: places[i]!, b, wide }));
  });
}

const onGround = (act: SceneAct) => !ELSEWHERE.has(act.kind) && !inSky(act);

/**
 * The clearings of a year within `reach` tile units of a tile, in its units; `perMeter` is how many
 * of the world's one tile a meter has.
 */
export function createClearings({ stops, moments }: CityHistory, perMeter: number) {
  const found = new Map<number, Clearing[]>();
  return (year: number, tile: TileAddress, reach: number): Clearing[] => {
    const stop = stopFor(stops, year);
    if (!stop) return [];
    let all = found.get(stop.year);
    if (!all) {
      const scenes = moments.flatMap((m) => (m.stop === stop.year && m.scene) || []);
      all = [...(stop.life ? [stop.life] : []), ...scenes].flatMap(({ acts }) =>
        acts.filter(onGround).flatMap((act) => clearingsIn(act, perMeter)),
      );
      found.set(stop.year, all);
    }
    const scale = 2 ** tile.z;
    const here = ({ x, y }: TilePoint) => ({
      x: x * scale - tile.x * EXTENT,
      y: y * scale - tile.y * EXTENT,
    });
    const near = (from: number, to: number, wide: number) =>
      Math.max(from, to) > -reach - wide && Math.min(from, to) < EXTENT + reach + wide;
    return all
      .map(({ a, b, wide }) => ({ a: here(a), b: here(b), wide: wide * scale }))
      .filter(({ a, b, wide }) => near(a.x, b.x, wide) && near(a.y, b.y, wide));
  };
}

/** Whether a clearing comes within `reach` of a place. */
export function touches({ a, b, wide }: Clearing, { x, y }: TilePoint, reach: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  const far = (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2;
  return far < (wide + reach) ** 2;
}

/** The part of a ring that is `limit` or farther along a direction (Sutherland–Hodgman). */
export function beyond(ring: readonly TilePoint[], nx: number, ny: number, limit: number) {
  const out: TilePoint[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring.at(i - 1)!,
      b = ring[i]!;
    const da = a.x * nx + a.y * ny - limit,
      db = b.x * nx + b.y * ny - limit;
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    if (db >= 0) out.push(b);
  }
  return out.length < 3 ? [] : out;
}

/** What is left of a ring without a clearing, which is square at its ends: the pieces round it. */
export function cutOut(ring: readonly TilePoint[], { a, b, wide }: Clearing) {
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  const [tx, ty] = long ? [(b.x - a.x) / long, (b.y - a.y) / long] : [1, 0];
  const pieces: (readonly TilePoint[])[] = [];
  let left = ring;
  for (const [nx, ny, end] of [
    [-ty, tx, a],
    [ty, -tx, a],
    [tx, ty, b],
    [-tx, -ty, a],
  ] as const) {
    const limit = end.x * nx + end.y * ny + wide;
    const piece = beyond(left, nx, ny, limit);
    if (piece.length) pieces.push(piece);
    left = beyond(left, -nx, -ny, -limit);
    if (!left.length) return [ring];
  }
  return pieces;
}
