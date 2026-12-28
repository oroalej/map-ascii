/**
 * The buildings in a dark block that make their own light (SPEC.md §4 "Storms"): a generator beside
 * the wall starts some seconds after the cut, its light falters twice, and then it holds until the
 * power is back. Which ones have one is for storm/generators.ts; here is when they burn, and where.
 */
import { project } from '../camera';
import type { LightGrid } from '../life/lights';
import { insidePolygon, type TilePoint } from '../raster/tile-space';
import { OWN_MARK } from './mark';
import { litAfter, type Outage } from './outage';

type LngLat = readonly [number, number];
export type Generator = {
  /** Where it stands beside the wall, and the way off that, a unit vector east and south. */
  at: LngLat;
  out: LngLat;
  /** The middle of the building, and where along its walls light falls out of it. */
  middle: LngLat;
  glow: readonly LngLat[];
  /** The building's outline, in as many parts as tiles it lies in, in Mercator pixels at zoom 0 (`project`), and the box round it. */
  parts: readonly (readonly (readonly TilePoint[])[])[];
  box: readonly [west: number, north: number, east: number, south: number];
  /** Which cell of the dark it is in (outage.ts `Block`), and how long after the cut it starts, ms. */
  cell: number;
  starts: number;
  seed: number;
};

/** After it started, when its light goes out and on again, ms; at last it stays on. */
const FALTERS = [260, 760, 1060, 1800] as const;
export const HOLDS_MS = FALTERS[3];
const falters = (ms: number) => FALTERS.filter((at) => ms >= at).length;

/** Whether it runs, and is to be seen and heard. It is shut off once the power is back there. */
export const runs = ({ starts, cell }: Generator, outage: Outage, now: number) =>
  now >= outage.since + starts &&
  (outage.back === undefined || now < outage.back + litAfter(outage, cell));
/** Whether there is light from it. */
export const lights = (generator: Generator, outage: Outage, now: number) =>
  runs(generator, outage, now) && falters(now - outage.since - generator.starts) % 2 === 0;
/**
 * Whether one of them has just started: it falters, and lightning too would have its light come on for
 * the third time in a second. Later on that is on again less often.
 */
export const starting = ({ generators = [], since }: Outage, now: number) =>
  generators.some(({ starts }) => now >= since + starts && now < since + starts + SETTLES);
const SETTLES = 1100;
/** Another number whenever a light goes on or off by them. */
export const turnsOf = ({ generators = [], since }: Outage, now: number) =>
  generators.reduce((sum, { starts }) => {
    const ms = now - since - starts;
    return ms < 0 ? sum : sum + 1 + falters(ms);
  }, 0);

const holds = ({ box, parts }: Generator, x: number, y: number) =>
  x >= box[0] &&
  y >= box[1] &&
  x <= box[2] &&
  y <= box[3] &&
  parts.some((rings) => insidePolygon(rings, { x, y }));

/** Whether a place is in a building that has light of its own just now. */
export function suppliedAt(outage: Outage, at: LngLat, now: number): boolean {
  if (!outage.generators?.length) return false;
  const [x, y] = project(at[0], at[1], 0);
  return outage.generators.some(
    (generator) => holds(generator, x, y) && lights(generator, outage, now),
  );
}

type Cells = { cols: number; rows: number; world: NonNullable<LightGrid['world']>; at: number[] };
/** Its building's cells on the grid as it was last asked for: the lights are packed every frame. */
const covers = new WeakMap<Generator, Cells>();
function cellsOf(
  generator: Generator,
  { cols, rows, world }: { cols: number; rows: number; world: Cells['world'] },
): readonly number[] {
  const saved = covers.get(generator);
  if (
    saved?.cols === cols &&
    saved.rows === rows &&
    world.every((value, i) => value === saved.world[i])
  )
    return saved.at;
  const [sx, sy, ox, oy] = world;
  const [west, north, east, south] = generator.box;
  const at: number[] = [];
  const last = [Math.min(cols - 1, Math.floor(east * sx - ox)), Math.min(rows - 1, Math.floor(south * sy - oy))] as const; // prettier-ignore
  for (let row = Math.max(0, Math.floor(north * sy - oy)); row <= last[1]; row++)
    for (let col = Math.max(0, Math.floor(west * sx - ox)); col <= last[0]; col++) {
      // A cell it has only a corner of is its own, or the windows there would stay dark.
      const inside = CORNERS.some(([x, y]) => holds(generator, (col + x + ox) / sx, (row + y + oy) / sy)); // prettier-ignore
      if (inside) at.push((row * cols + col) * 4 + 2);
    }
  covers.set(generator, { cols, rows, world: [...world] as Cells['world'], at });
  return at;
}
const CORNERS = [
  [0.5, 0.5],
  [0.1, 0.1],
  [0.9, 0.1],
  [0.1, 0.9],
  [0.9, 0.9],
] as const;

/** Tells the shaders of them, over the marks of the dark round them (power/pack.ts). */
export function packGenerators(
  out: Uint8Array,
  { cols, rows, world }: Pick<LightGrid, 'cols' | 'rows' | 'world'>,
  outage: Outage,
  now: number,
) {
  if (!world) return;
  for (const generator of outage.generators ?? [])
    if (lights(generator, outage, now))
      for (const at of cellsOf(generator, { cols, rows, world }))
        // A lamp's head stays one.
        if (out[at] !== 255) out[at] = OWN_MARK;
}
