/**
 * Lone lamps: a dim bulb here and there where no streetlights stand (SPEC.md §4 "Life layer"): along
 * the lanes of the neighborhoods, on farm tracks, and on the wall of a house in the fields. Which
 * ones there are, and which of two that are too close, comes from a street's or a house's id alone,
 * so a lamp stays where it is whichever zoom or tile it is placed from. Only just beyond a tile's
 * edge its lamps don't know of each other. The rest of a streetlight's life is theirs too: dusk, switches,
 * brownouts, moths.
 */
import { DEFAULT_ROAD_WIDTH_M } from '@atlas/shared';
import { LampState } from '../life/lights';
import { sample } from '../life/random';
import { dist } from '../math';
import { onSegment } from './road-lines';
import { insidePolygon, type TilePoint } from './tile-space';

export const LONE = {
  /** From this tile zoom on: before that none is seen. */
  zoom: 15,
  /** Places for one along a lane, so many m apart at the equator, and the share of them that has one. */
  apart: 48,
  lane: 0.5,
  track: 0.16,
  /** The share of the houses in or beside a field with one on their wall, and how near it is, m. */
  house: 0.45,
  field: 18,
  /** Streetlights and other lone lamps keep it so far off, m. */
  lit: 26,
  own: 30,
  /** How far its light is from its foot, and that of one on a wall, m. */
  arm: 1.6,
  wall: 0.9,
} as const;

const DRAWS = {
  there: 1301,
  side: 1302,
  tint: 1303,
  wall: 1304,
  phase: 1305,
  look: 1306,
  first: 1307,
} as const;

/** A lane without streetlights, or a farm track. */
export type Lane = { points: readonly TilePoint[]; width: number; id: number; track?: boolean };
/** A house, by its outline. */
export type Cottage = { ring: readonly TilePoint[]; id: number };
export type LoneLampInput = {
  lanes: readonly Lane[];
  cottages: readonly Cottage[];
  fields: readonly (readonly (readonly TilePoint[])[])[];
  /** The lines of the streets with streetlights. */
  lit: readonly (readonly TilePoint[])[];
};

const near = (p: TilePoint, line: readonly TilePoint[], reach: number) =>
  line.some((b, i) => onSegment(p, line[i - 1] ?? b, b).off < reach);

/** Whether a place is in the box round these points, or so far beside it: that alone rules out most. */
const boxed = (points: readonly TilePoint[], reach: number) => {
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) {
    [west, east] = [Math.min(west, x), Math.max(east, x)];
    [north, south] = [Math.min(north, y), Math.max(south, y)];
  }
  return ({ x, y }: TilePoint) =>
    x > west - reach && x < east + reach && y > north - reach && y < south + reach;
};

/**
 * Where a piece of a street, from `a` to `b`, crosses a lattice of the world along its main axis, as
 * streetlights are placed: every `step`, `phase` of one on. `n` is always the same for a place, and
 * `rate` how much of the axis goes by along the street.
 */
export function* crossings(
  a: TilePoint,
  b: TilePoint,
  step: number,
  origin: TilePoint,
  phase = 0,
): Generator<{ n: number; foot: TilePoint; hx: number; hy: number; rate: number }> {
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  if (!long) return;
  const [hx, hy] = [(b.x - a.x) / long, (b.y - a.y) / long];
  const level = Math.abs(hx) >= Math.abs(hy);
  const [from, rate] = level ? [origin.x + a.x, hx] : [origin.y + a.y, hy];
  const to = from + rate * long;
  for (
    let n = Math.ceil(Math.min(from, to) / step - phase);
    (n + phase) * step <= Math.max(from, to);
    n++
  ) {
    const t = ((n + phase) * step - from) / rate;
    if (t >= 0 && t < long) yield { n, foot: { x: a.x + hx * t, y: a.y + hy * t }, hx, hy, rate };
  }
}

/**
 * `LAMP_STRIDE` numbers a lamp, as `placeTileLamps` has them. A tile's unit is `unitMeters` there, and
 * `across` m at the equator: the lattice of the world goes by that, for every row of tiles has its own
 * `unitMeters`.
 */
export function placeLoneLamps(
  { lanes, cottages, fields, lit }: LoneLampInput,
  unitMeters: number,
  across: number,
  extent: number,
  origin: TilePoint = { x: 0, y: 0 },
): number[] {
  const m = 1 / unitMeters;
  const streets = lit.map((line) => ({ line, by: boxed(line, LONE.lit * m) }));
  const free = (p: TilePoint) =>
    !streets.some(({ line, by }) => by(p) && near(p, line, LONE.lit * m));
  const found: { p: TilePoint; first: number; lamp: readonly number[] }[] = [];
  /** The `n`th of `id`, at `p`, that shines at `way` from there; `foot` is what it stands clear of. */
  const add = (
    id: number,
    n: number,
    p: TilePoint,
    way: TilePoint,
    foot: TilePoint,
    arm: number,
  ) => {
    const [draw, look, first] = [DRAWS.tint, DRAWS.look, DRAWS.first].map((of) => sample(id, n, of)) as [number, number, number]; // prettier-ignore
    // Warm ones and pale ones: the bits above the lowest three are its tint (life/lights.ts).
    const tint = draw < 0.45 ? 0 : draw < 0.85 ? 2 : 1;
    const seed = Math.floor(look * 8) | (tint << 3);
    const lamp = [p.x, p.y, LampState.working, seed, p.x + way.x * arm * m, p.y + way.y * arm * m, foot.x, foot.y]; // prettier-ignore
    found.push({ p, first, lamp });
  };
  const step = LONE.apart / across;
  for (const { points, width, id, track } of lanes) {
    const off = ((width || DEFAULT_ROAD_WIDTH_M) / 2 + 0.4) * m;
    // Lanes side by side have theirs at places of their own.
    const phase = sample(id, 0, DRAWS.phase);
    for (let i = 1; i < points.length; i++) {
      for (const { n, foot, hx, hy, rate } of crossings(
        points[i - 1]!,
        points[i]!,
        step,
        origin,
        phase,
      )) {
        if (sample(id, n, DRAWS.there) >= (track ? LONE.track : LONE.lane)) continue;
        // The same side whichever way the line runs.
        const side = (sample(id, n, DRAWS.side) < 0.5 ? 1 : -1) * (rate < 0 ? -1 : 1);
        const [nx, ny] = [-hy * side, hx * side];
        const p = { x: foot.x + nx * off, y: foot.y + ny * off };
        add(id, n, p, { x: -nx, y: -ny }, foot, LONE.arm);
      }
    }
  }
  const reach = LONE.field * m;
  const plots = fields.map((field) => ({ field, by: boxed(field[0] ?? [], reach) }));
  for (const { ring, id } of fields.length ? cottages : []) {
    if (sample(id, 0, DRAWS.there) >= LONE.house || ring.length < 4) continue;
    const middle = ring
      .slice(1)
      .reduce(
        (sum, p) => ({ x: sum.x + p.x / (ring.length - 1), y: sum.y + p.y / (ring.length - 1) }),
        { x: 0, y: 0 },
      );
    const beside = plots.filter(({ by }) => by(middle));
    if (!beside.length) continue;
    const around = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => ({ x: middle.x + x! * reach, y: middle.y + y! * reach })); // prettier-ignore
    if (!beside.some(({ field }) => around.some((p) => insidePolygon(field, p)))) continue;
    // On one of its longer walls.
    const walls = ring
      .slice(1)
      .map((b, i) => ({ a: ring[i]!, b, long: Math.hypot(b.x - ring[i]!.x, b.y - ring[i]!.y) }))
      .sort((one, two) => two.long - one.long);
    const wall = walls[sample(id, 0, DRAWS.wall) < 0.5 ? 0 : 1]!;
    if (!wall.long) continue;
    const at = { x: (wall.a.x + wall.b.x) / 2, y: (wall.a.y + wall.b.y) / 2 };
    let way = { x: (wall.b.y - wall.a.y) / wall.long, y: (wall.a.x - wall.b.x) / wall.long };
    if (insidePolygon([ring], { x: at.x + way.x * 0.5 * m, y: at.y + way.y * 0.5 * m }))
      way = { x: -way.x, y: -way.y };
    const foot = { x: at.x + way.x * 3 * m, y: at.y + way.y * 3 * m };
    add(id, 0, at, way, foot, LONE.wall);
  }
  const kept: TilePoint[] = [];
  const out: number[] = [];
  for (const { p, lamp } of found.sort((a, b) => a.first - b.first)) {
    if (kept.some((k) => dist(k, p) < LONE.own * m) || !free(p)) continue;
    kept.push(p);
    // One beyond the edge is the next tile's, but keeps others off all the same.
    if (p.x >= 0 && p.y >= 0 && p.x < extent && p.y < extent) out.push(...lamp);
  }
  return out;
}
