/**
 * Where the city's bats sleep by day, and the way they take at sunset (bats.ts): one big tree or wood
 * in a tile, and a winding line from it over the streets with the most lamps. All of it follows from
 * the tile alone, so nothing moves as its neighbors come and go.
 */
import {
  localMetricProjection,
  metersPerUnit,
  TILE_EXTENT,
  tileToLngLat,
  utilitySeed,
} from '@atlas/shared';
import { areasOf } from '../life/areas';
import { Habitat } from '../life/birds';
import { sample } from '../life/exhaust';
import { LAMP_STRIDE, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import type { TilePoint } from '../raster/tile-space';
import type { LngLat } from './scene';

export const ROOST = {
  /**
   * How far from the edges of its tile their tree stands, as a share of the tile's side, which is
   * some 600 m, and how much less one there is worth than one in the middle: few of them are then
   * within `apart` m of each other, where only one has bats.
   */
  inset: 0.04,
  edge: 0.65,
  apart: 340,
  /** The smallest crown they sleep in, m from the trunk to where its branches swing. */
  crown: 7,
  /** A mapped wood counts as a crown so wide, m: it has no trees of its own to choose from. */
  wood: 9,
  /** The round they fly over their tree before they leave: how wide, m, and how many times. */
  wheel: [6, 11],
  turns: 1.15,
  /** How far they go on from there, m. */
  flight: [140, 220],
  /** The streets they may head for are so far off, m. */
  lamps: [40, 260],
  /** How far to either side their way winds, m, and how long its bends are, m. */
  wind: 11,
  bends: [90, 130],
  /** Meters between two points of the way, and how far beside it anyone flies at most. */
  step: 2,
  beside: 30,
} as const;

export type Roost = {
  seed: number;
  /** 0-1: from further away only the ones with a low one show. */
  rank: number;
  at: LngLat;
  /** From its trunk to the ends of its branches, m. */
  crown: number;
  /** The way from the trunk, m east and north of it, a point every `ROOST.step` m. */
  way: Float32Array;
  /** Which way is to the left of each of them, evened out, so that who flies there cuts the bends. */
  left: Float32Array;
  /** How long that is, how much of it is their round over the tree, and how far it gets, m. */
  length: number;
  wheel: number;
  reach: number;
  /** How far it goes across and up the map in all, m. */
  spans: readonly [number, number];
};

const TAU = 2 * Math.PI;
export const ramp = (at: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (at - from) / (to - from)));
export const smooth = (at: number) => at * at * (3 - 2 * at);
export const between = ([from, to]: readonly [number, number], share: number) =>
  from + (to - from) * share;

type Crown = TilePoint & { reach: number };
/**
 * The crowns in a tile: nobody parks under one, so each is among its areas as a circle of 24 sides
 * round the trunk (raster/geometry.ts `addCrown`), which nothing that is mapped ever is.
 */
function crownsOf(geo: LifeGeometry): Crown[] {
  const crowns: Crown[] = [];
  for (const { kind, rings } of areasOf(geo) ?? []) {
    const ring = rings[0]!;
    if (kind !== 'parking-exclusion' || rings.length > 1 || ring.length !== 25) continue;
    const x = (ring[0]!.x + ring[12]!.x) / 2,
      y = (ring[0]!.y + ring[12]!.y) / 2;
    const reach = Math.hypot(ring[0]!.x - x, ring[0]!.y - y);
    const round = (i: number) => Math.abs(Math.hypot(ring[i]!.x - x, ring[i]!.y - y) / reach - 1);
    if (round(6) < 1e-3 && round(17) < 1e-3) crowns.push({ x, y, reach });
  }
  return crowns;
}

/** Which way they go, east and north: where the most lamps are, or else open ground or water, if any. */
function headingFrom(geo: LifeGeometry, from: TilePoint, meters: number, seed: number): number {
  const ways = 16;
  const pull = Array.from({ length: ways }, (_, i) => 0.4 * sample(seed, i, 11));
  const toward = (x: number, y: number, weight: number) => {
    const [east, north] = [(x - from.x) * meters, (from.y - y) * meters];
    const far = Math.hypot(east, north);
    if (far < ROOST.lamps[0] || far > ROOST.lamps[1]) return;
    // Its own way, and a little of the two beside it.
    const way = Math.round((Math.atan2(north, east) / TAU) * ways) + ways;
    for (const i of [-1, 0, 1]) pull[(way + i) % ways]! += i ? weight / 2 : weight;
  };
  const { lamps, roosts, roostHabitats } = geo;
  for (let i = 0; i < lamps.length; i += LAMP_STRIDE) toward(lamps[i]!, lamps[i + 1]!, 1);
  if (!lamps.length)
    roostHabitats.forEach((habitat, i) => {
      if (habitat === Habitat.water || habitat === Habitat.field)
        toward(roosts[i * 2]!, roosts[i * 2 + 1]!, 1);
    });
  return (pull.indexOf(Math.max(...pull)) / ways) * TAU + (sample(seed, 0, 12) - 0.5) * 0.4;
}

/** Up out of the crown in a widening round, and off in a line that winds. */
function wayFrom(seed: number, crown: number, heading: number) {
  const round = Math.min(ROOST.wheel[1], Math.max(ROOST.wheel[0], 0.75 * crown));
  const turn = sample(seed, 0, 21) < 0.5 ? 1 : -1;
  const raw: [number, number][] = [];
  // It ends where the round points the way they leave.
  const last = heading - (turn * TAU) / 4;
  const parts = 96;
  for (let i = 0; i <= parts; i++) {
    const gone = i / parts;
    const angle = last - turn * TAU * ROOST.turns * (1 - gone);
    const out = round * (0.12 + 0.88 * Math.sin((Math.min(1, gone / 0.5) * TAU) / 4));
    raw.push([Math.cos(angle) * out, Math.sin(angle) * out]);
  }
  const wheeled = raw.length;
  const [x0, y0] = raw.at(-1)!;
  const [east, north] = [Math.cos(heading), Math.sin(heading)];
  const far = between(ROOST.flight, sample(seed, 0, 22));
  const bend = between(ROOST.bends, sample(seed, 0, 23));
  const [first, second] = [TAU * sample(seed, 0, 24), TAU * sample(seed, 0, 25)];
  for (let on = 2; on <= far; on += 2) {
    const aside =
      ROOST.wind * smooth(ramp(on, 0, 60)) * (Math.sin((TAU * on) / bend + first) + 0.3 * Math.sin((TAU * on) / (0.43 * bend) + second)); // prettier-ignore
    raw.push([x0 + east * on - north * aside, y0 + north * on + east * aside]);
  }
  // Evenly spaced points, so that a place along it is one lookup.
  const way: number[] = [...raw[0]!];
  let [length, wheel, reach, across, up, next] = [0, 0, 0, 0, 0, ROOST.step as number];
  for (let i = 1; i < raw.length; i++) {
    const [ax, ay] = raw[i - 1]!,
      [bx, by] = raw[i]!;
    const long = Math.hypot(bx - ax, by - ay);
    for (; next <= length + long; next += ROOST.step) {
      const share = (next - length) / long;
      way.push(ax + (bx - ax) * share, ay + (by - ay) * share);
    }
    length += long;
    if (i < wheeled) wheel = length;
    reach = Math.max(reach, Math.hypot(bx, by));
    across += Math.abs(bx - ax);
    up += Math.abs(by - ay);
  }
  const points = way.length / 2;
  const left = new Float32Array(way.length);
  for (let i = 0; i < points; i++) {
    const even = 1 + Math.round(ramp(i * ROOST.step - 0.8 * wheel, 0, 60) * 9);
    const [from, to] = [2 * Math.max(0, i - even), 2 * Math.min(points - 1, i + even)];
    const [dx, dy] = [way[to]! - way[from]!, way[to + 1]! - way[from + 1]!];
    const long = Math.hypot(dx, dy) || 1;
    left.set([-dy / long, dx / long], 2 * i);
  }
  return {
    way: Float32Array.from(way),
    left,
    length: (points - 1) * ROOST.step,
    wheel,
    reach,
    spans: [across, up] as const,
  };
}

function findRoost({ tile, life }: LifeTile): Roost | undefined {
  // Single trees are on the deepest tiles only, and anything with a crown has a perch or a wood.
  if (!life.perches.length && !life.roostHabitats.includes(Habitat.trees)) return undefined;
  const meters = metersPerUnit(tile);
  const seed = utilitySeed(`bats:${tile.z}/${tile.x}/${tile.y}`);
  const [least, most] = [ROOST.inset * TILE_EXTENT, (1 - ROOST.inset) * TILE_EXTENT];
  let best: Crown | undefined,
    top = 0;
  const half = TILE_EXTENT / 2;
  const consider = (crown: Crown) => {
    const { x, y, reach } = crown;
    if (x < least || y < least || x > most || y > most || reach * meters < ROOST.crown) return;
    // The big ones first, but not always the very biggest.
    const middle = 1 - (2 * Math.max(Math.abs(x - half), Math.abs(y - half))) / TILE_EXTENT;
    const chance = 0.7 + 0.6 * sample(seed ^ Math.round(x), Math.round(y), 1);
    const worth = reach * chance * (1 - ROOST.edge * (1 - Math.min(1, 2 * middle)));
    if (worth > top) [best, top] = [crown, worth];
  };
  for (const crown of crownsOf(life)) consider(crown);
  life.roostHabitats.forEach((habitat, i) => {
    if (habitat !== Habitat.trees) return;
    consider({ x: life.roosts[i * 2]!, y: life.roosts[i * 2 + 1]!, reach: ROOST.wood / meters });
  });
  if (!best) return undefined;
  const crown = best.reach * meters;
  return {
    seed,
    rank: sample(seed, 0, 2),
    at: tileToLngLat(tile, best),
    crown,
    ...wayFrom(seed, crown, headingFrom(life, best, meters, seed)),
  };
}

const found = new WeakMap<LifeGeometry, { roost: Roost | undefined }>();
/** How many new tiles are looked through in a frame: each takes a millisecond or so. */
const LOOKS = 2;

/** A roost whose way may be in view. `shut`: it is too near to another one for bats to leave it. */
export type RoostInView = { roost: Roost; shut: boolean };

/**
 * The roosts whose way may show in the bounds, those first that also show from afar; or undefined
 * while there are tiles that have not been looked through, which may shut some of them.
 */
export function roostsIn(
  tiles: readonly LifeTile[],
  [west, south, east, north]: readonly [number, number, number, number],
): readonly RoostInView[] | undefined {
  const all: Roost[] = [];
  let left = LOOKS;
  for (const tile of tiles) {
    let known = found.get(tile.life);
    if (!known) {
      if (!left--) return undefined;
      found.set(tile.life, (known = { roost: findRoost(tile) }));
    }
    if (known.roost) all.push(known.roost);
  }
  if (!all.length) return [];
  all.sort((a, b) => a.rank - b.rank);
  const { to } = localMetricProjection(all[0]!.at);
  const [x0, y0] = to([west, south]),
    [x1, y1] = to([east, north]);
  const open: { x: number; y: number }[] = [];
  const roosts: RoostInView[] = [];
  for (const roost of all) {
    const [x, y] = to(roost.at);
    const shut = open.some((one) => Math.hypot(one.x - x, one.y - y) < ROOST.apart);
    if (!shut) open.push({ x, y });
    const far = roost.reach + ROOST.beside;
    if (x + far > x0 && x - far < x1 && y + far > y0 && y - far < y1) roosts.push({ roost, shut });
  }
  return roosts;
}
