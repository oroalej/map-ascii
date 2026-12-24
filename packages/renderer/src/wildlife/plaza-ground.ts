/**
 * What the tiles know of the ground round a plaza's monuments (wildlife/plazas.ts): what stands there,
 * where a street runs, how far the crowns of its trees reach, and where people walk; and by all of
 * that the open rounds in it. It goes by the tiles alone, so every visitor finds the same ones.
 */
import { localMetricProjection, pointInPolygon } from '@atlas/shared';
import { flatAreasOf } from '../life/areas';
import { sample } from '../life/exhaust';
import {
  LifeLine,
  PLACE_CODES,
  PLACE_STRIDE,
  physicalSeasonalRecords,
  type LifeArea,
  type LifeGeometry,
} from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import type { LngLat } from './scene';

export const ROUND = {
  /** It is so wide, m from its middle, and this much further to a street, a wall or a crown. */
  radius: 3.5,
  beside: 0.2,
  /**
   * How far its middle is from the monument, m; how far would be best, clear of those who look at it
   * and of what they say, which stands over them; and what each meter less, and more, takes from it.
   */
  off: [5.6, 27],
  best: 16,
  less: 0.5,
  more: 0.35,
  /**
   * How many are looked at round all of a plaza's monuments, so many in a step, and how many of the
   * best are kept that are so many m from each other: there is one to choose on every side of it.
   */
  tries: 400,
  step: 50,
  keeps: 12,
  apart: 2.5,
  /** More room than this round one, m, makes it no better. */
  room: 9,
  /** People keep to their paths: so close to one, m, it loses this for each meter it is closer. */
  walks: [4.5, 1.3],
  /**
   * It is looked at in so many places round its middle, m, and so many of them have to be laid with
   * something: it may be at the edge of the paving, but not half on bare ground.
   */
  laid: { at: 2.6, places: 8, least: 6 },
  /** Whoever sits on a bench has so much room, m. */
  bench: 0.9,
  /** Of the circle that a crown may swing over in a storm, this is where it is; and its rim, m. */
  crown: 0.5,
  rim: 0.3,
} as const;

const SOLID: ReadonlySet<LifeArea['kind']> = new Set([
  'blocked',
  'vehicle-blocked',
  'carriageway',
  'crossing',
  'parking',
]);
const BENCH = PLACE_CODES.indexOf('bench');
const LEAST = ROUND.radius + ROUND.beside;
const RIM = Array.from({ length: ROUND.laid.places }, (_, i) => {
  const way = (2 * Math.PI * i) / ROUND.laid.places;
  return [Math.cos(way) * ROUND.laid.at, Math.sin(way) * ROUND.laid.at] as const;
});

/** Meters east and north of the plaza: the rings of an area, and the box round it. */
type Shape = {
  rings: (readonly [number, number])[][];
  box: readonly [number, number, number, number];
};
type Ground = {
  /** Where nobody stands, and their edges, four numbers each. */
  solid: Shape[];
  edges: number[];
  /** Paving, parks and lawns, and what else belongs to somebody's grounds. */
  laid: Shape[];
  /** Crowns, benches and what is put up for a season: x, y and radius. */
  disks: number[];
  /** Where people walk, four numbers for each stretch. */
  walks: number[];
};

const inside = ({ rings, box: [west, south, east, north] }: Shape, x: number, y: number) =>
  x > west && x < east && y > south && y < north && pointInPolygon([x, y], rings);

/** So many areas of a tile are looked at in a step; it has a few thousand. */
const AREAS = 500;
/** All of it within so many meters of a place, a part of a tile at a step. */
function* groundRound(
  at: LngLat,
  tiles: readonly LifeTile[],
  far: number,
): Generator<void, Ground, void> {
  const ground: Ground = { solid: [], edges: [], laid: [], disks: [], walks: [] };
  const { to } = localMetricProjection([...at]);
  for (const { tile, life } of tiles) {
    yield* addTile(ground, life, lngLatToTile(tile, ...at), metersPerUnit(tile), far);
    yield;
    // What is put up there for a season has its place all year; its records may have to be parsed
    // first, hence the step before.
    for (const record of physicalSeasonalRecords(life)) {
      const [x, y] = to(record.at);
      const radius =
        record.kind === 'carnival' ? Math.hypot(...record.size_m) / 2 : record.radius_m;
      if (Math.hypot(x, y) < far + radius) ground.disks.push(x, y, radius);
    }
    yield;
  }
  return ground;
}
function* addTile(
  { solid, edges, laid, disks, walks }: Ground,
  life: LifeGeometry,
  from: { x: number; y: number },
  per: number,
  far: number,
): Generator<void, void, void> {
  const { kinds, rings: flat } = flatAreasOf(life);
  const { coords, rings: starts, polys } = flat;
  const reach = far / per;
  const [west, east, north, south] = [from.x - reach, from.x + reach, from.y - reach, from.y + reach]; // prettier-ignore
  const add = (list: Shape[], rings: Shape['rings'], walls: boolean) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
    for (const [x, y] of rings[0]!) {
      [box[0], box[1]] = [Math.min(box[0], x), Math.min(box[1], y)];
      [box[2], box[3]] = [Math.max(box[2], x), Math.max(box[3], y)];
    }
    list.push({ rings, box });
    if (!walls) return;
    for (const ring of rings)
      ring.forEach(([ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length]!;
        // Not one that runs past, out of reach.
        if (Math.max(ax, bx) < -far || Math.min(ax, bx) > far) return;
        if (Math.max(ay, by) >= -far && Math.min(ay, by) <= far) edges.push(ax, ay, bx, by);
      });
  };
  for (let area = 0; area < kinds.length; area++) {
    if (area % AREAS === AREAS - 1) yield;
    const kind = kinds[area]!;
    // Its box, in the tile's own units: most of the thousands of areas of a tile are nowhere near.
    const [first, last] = [2 * starts[polys[area]!]!, 2 * starts[polys[area]! + 1]!];
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = first; i < last; i += 2) {
      const x = coords[i]!,
        y = coords[i + 1]!;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
    if (left > east || right < west || top > south || bottom < north) continue;
    const points = (last - first) / 2;
    if (kind === 'parking-exclusion' && points === 25) {
      // Nobody parks under a crown: each is a circle of 24 sides (raster/geometry.ts `addCrown`).
      const [x, y] = [(left + right) / 2, (top + bottom) / 2];
      const radius = ((right - left) / 2) * per * ROUND.crown + ROUND.rim;
      disks.push((x - from.x) * per, (from.y - y) * per, radius);
      continue;
    }
    const rings: Shape['rings'] = [];
    for (let ring = polys[area]!; ring < polys[area + 1]!; ring++) {
      const one: [number, number][] = [];
      for (let i = 2 * starts[ring]!; i < 2 * starts[ring + 1]!; i += 2)
        one.push([(coords[i]! - from.x) * per, (from.y - coords[i + 1]!) * per]);
      rings.push(one);
    }
    if (kind === 'peddler-exclusion') add(laid, rings, false);
    // A mapped wood is as good as a wall: what is under it does not show.
    else if (SOLID.has(kind) || kind === 'parking-exclusion') add(solid, rings, true);
  }
  const { places, coords: points, starts: lines, kinds: ways = [] } = life;
  for (let i = 0; i < places.length; i += PLACE_STRIDE)
    if (places[i + 2] === BENCH) disks.push((places[i]! - from.x) * per, (from.y - places[i + 1]!) * per, ROUND.bench); // prettier-ignore
  ways.forEach((way, line) => {
    if (way !== LifeLine.path && way !== LifeLine.plaza) return;
    for (let v = lines[line]!; v + 1 < lines[line + 1]!; v++) {
      const [ax, ay] = [(points[2 * v]! - from.x) * per, (from.y - points[2 * v + 1]!) * per];
      const [bx, by] = [(points[2 * v + 2]! - from.x) * per, (from.y - points[2 * v + 3]!) * per];
      if (Math.max(ax, bx) < -far || Math.min(ax, bx) > far) continue;
      if (Math.max(ay, by) >= -far && Math.min(ay, by) <= far) walks.push(ax, ay, bx, by);
    }
  });
}

/** How far it is to the nearest of some stretches, m, squared; or `most`, if that is nearer. */
function nearest(x: number, y: number, edges: readonly number[], most: number): number {
  let near = most;
  // Plain numbers: this goes over a hundred thousand of them for a plaza.
  for (let i = 0; i < edges.length; i += 4) {
    const ax = edges[i]! - x,
      ay = edges[i + 1]! - y;
    const dx = edges[i + 2]! - x - ax,
      dy = edges[i + 3]! - y - ay;
    const long = dx * dx + dy * dy;
    let along = long && -(ax * dx + ay * dy) / long;
    along = along < 0 ? 0 : along > 1 ? 1 : along;
    const offX = ax + dx * along,
      offY = ay + dy * along;
    const off = offX * offX + offY * offY;
    if (off < near) near = off;
  }
  return near;
}
/** How far it is from there to anything that stands there, m, up to `ROUND.room`; 0 if too near. */
function roomAt(x: number, y: number, { solid, edges, laid, disks }: Ground): number {
  let room = Math.sqrt(nearest(x, y, edges, ROUND.room ** 2));
  for (let i = 0; i < disks.length; i += 3)
    room = Math.min(room, Math.hypot(disks[i]! - x, disks[i + 1]! - y) - disks[i + 2]!);
  if (room < LEAST) return 0;
  const isLaid = (x: number, y: number) => laid.some((shape) => inside(shape, x, y));
  if (!isLaid(x, y) || RIM.filter(([dx, dy]) => isLaid(x + dx, y + dy)).length < ROUND.laid.least)
    return 0;
  return solid.some((shape) => inside(shape, x, y)) ? 0 : room;
}

/**
 * The open rounds near a plaza's monuments, the best first: those with the most room, close by and
 * off the paths, but not always just those. It is some work, so it goes in steps of well under a ms.
 */
export function* roundsOf(
  seed: number,
  among: readonly LngLat[],
  tiles: readonly LifeTile[],
): Generator<void, LngLat[], void> {
  const at = among[0]!;
  const { to, from } = localMetricProjection([...at]);
  const [least, most] = ROUND.off;
  const middles = among.map((place) => to(place));
  const reach = Math.max(...middles.map((middle) => Math.hypot(...middle))) + most + ROUND.room;
  const ground = yield* groundRound(at, tiles, reach);
  const rounds: { x: number; y: number; good: number }[] = [];
  const tries = Math.ceil(ROUND.tries / middles.length);
  const turn = 2 * Math.PI * sample(seed, 0, 231);
  for (const [place, [x0, y0]] of middles.entries())
    for (let i = 0; i < tries; i++) {
      if (i % ROUND.step === 0) yield;
      const far = Math.sqrt(least ** 2 + (most ** 2 - least ** 2) * ((i + 0.5) / tries));
      const way = turn + i * 2.399963;
      const [x, y] = [x0 + Math.cos(way) * far, y0 + Math.sin(way) * far];
      // Not right beside another of them.
      if (middles.some(([mx, my]) => Math.hypot(mx - x, my - y) < least)) continue;
      const room = roomAt(x, y, ground);
      if (!room) continue;
      const [near, costs] = ROUND.walks;
      const walk = near - Math.sqrt(nearest(x, y, ground.walks, near ** 2));
      const off = far - ROUND.best;
      const away = off * (off < 0 ? -ROUND.less : ROUND.more);
      const dice = sample(seed, place * tries + i, 232);
      rounds.push({ x, y, good: room - away - costs * walk + dice });
    }
  const best: typeof rounds = [];
  for (const round of rounds.sort((a, b) => b.good - a.good)) {
    if (best.length === ROUND.keeps) break;
    if (best.every(({ x, y }) => Math.hypot(x - round.x, y - round.y) >= ROUND.apart))
      best.push(round);
  }
  return best.map(({ x, y }) => from([x, y]));
}
