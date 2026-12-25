/**
 * Lone lamps: a dim bulb here and there where no streetlights stand (SPEC.md §4 "Life layer"): along
 * the lanes of the neighborhoods, on farm tracks, and on the wall of a house in the fields. Which
 * ones there are comes from a street's or a house's id alone, so a lamp stays where it is whichever
 * tile or zoom it is placed from. The rest of a streetlight's life is theirs too: dusk, switches,
 * brownouts, moths.
 */
import { DEFAULT_ROAD_WIDTH_M } from '@atlas/shared';
import { LampState, placeSeed } from '../life/lights';
import { sample } from '../life/random';
import { insidePolygon, type TilePoint } from './tile-space';

export const LONE = {
  /** Places for one along a lane, so many m apart, and the share of them that has one. */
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

const DRAWS = { there: 1301, side: 1302, tint: 1303, wall: 1304, phase: 1305 } as const;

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
  line.some((b, i) => {
    const a = line[i - 1] ?? b;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const long = dx * dx + dy * dy;
    const t = long ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long)) : 0;
    return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) < reach;
  });

/** `LAMP_STRIDE` numbers a lamp, as `placeTileLamps` has them. */
export function placeLoneLamps(
  { lanes, cottages, fields, lit }: LoneLampInput,
  unitMeters: number,
  extent: number,
  origin: TilePoint = { x: 0, y: 0 },
): number[] {
  const out: number[] = [];
  const kept: TilePoint[] = [];
  const m = 1 / unitMeters;
  /** One at `p`, that shines at `way` from there; `foot` is what it stands clear of. */
  const add = (p: TilePoint, way: TilePoint, foot: TilePoint, arm: number, draw: number) => {
    if (p.x < 0 || p.y < 0 || p.x >= extent || p.y >= extent) return;
    if (kept.some((k) => Math.hypot(k.x - p.x, k.y - p.y) < LONE.own * m)) return;
    if (lit.some((line) => near(p, line, LONE.lit * m))) return;
    kept.push(p);
    // Warm ones and pale ones: the bits above the lowest three are its tint (life/lights.ts).
    const tint = draw < 0.45 ? 0 : draw < 0.85 ? 2 : 1;
    const seed = placeSeed((origin.x + p.x) * unitMeters, (origin.y + p.y) * unitMeters);
    out.push(p.x, p.y, LampState.working, ((seed >>> 8) & 7) | (tint << 3));
    out.push(p.x + way.x * arm * m, p.y + way.y * arm * m, foot.x, foot.y);
  };
  const step = LONE.apart * m;
  for (const { points, width, id, track } of lanes) {
    const off = ((width || DEFAULT_ROAD_WIDTH_M) / 2 + 0.4) * m;
    // Lanes side by side have theirs at places of their own.
    const phase = sample(id, 0, DRAWS.phase);
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!];
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (!long) continue;
      const [hx, hy] = [(b.x - a.x) / long, (b.y - a.y) / long];
      // Where it crosses a lattice of the world, along its main axis, as streetlights are placed.
      const across = Math.abs(hx) >= Math.abs(hy);
      const [from, rate] = across ? [origin.x + a.x, hx] : [origin.y + a.y, hy];
      const to = from + rate * long;
      for (
        let n = Math.ceil(Math.min(from, to) / step - phase);
        (n + phase) * step <= Math.max(from, to);
        n++
      ) {
        const t = ((n + phase) * step - from) / rate;
        if (t < 0 || t >= long) continue;
        if (sample(id, n, DRAWS.there) >= (track ? LONE.track : LONE.lane)) continue;
        // The same side whichever way the line runs.
        const side = (sample(id, n, DRAWS.side) < 0.5 ? 1 : -1) * ((across ? hx : hy) < 0 ? -1 : 1);
        const [nx, ny] = [-hy * side, hx * side];
        const foot = { x: a.x + hx * t, y: a.y + hy * t };
        const p = { x: foot.x + nx * off, y: foot.y + ny * off };
        add(p, { x: -nx, y: -ny }, foot, LONE.arm, sample(id, n, DRAWS.tint));
      }
    }
  }
  if (!fields.length) return out;
  const reach = LONE.field * m;
  for (const { ring, id } of cottages) {
    if (sample(id, 0, DRAWS.there) >= LONE.house || ring.length < 4) continue;
    const middle = ring
      .slice(1)
      .reduce(
        (sum, p) => ({ x: sum.x + p.x / (ring.length - 1), y: sum.y + p.y / (ring.length - 1) }),
        { x: 0, y: 0 },
      );
    const around = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => ({ x: middle.x + x! * reach, y: middle.y + y! * reach })); // prettier-ignore
    if (!fields.some((field) => around.some((p) => insidePolygon(field, p)))) continue;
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
    add(at, way, foot, LONE.wall, sample(id, 0, DRAWS.tint));
  }
  return out;
}
