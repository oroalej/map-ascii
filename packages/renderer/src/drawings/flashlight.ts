/**
 * What the visitor's flashlight (touch/flashlight.ts) does to the ground besides lighting it: what
 * stands in it throws a shadow away from its middle, and water glitters. Both are whole characters of
 * the ground, worked out here and laid out under whoever moves (drawings/agents.ts).
 */
import { cellHash } from '../glyphs/select';
import { sample } from '../life/exhaust';
import type { StreetFixture } from '../life/fixtures';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { TREE_STRIDE } from '../raster/tree-records';
import type { TreeTile } from '../species';
import type { Beam } from '../touch/flashlight';
import type { PickGrid } from './frame';
import { Role, type Stamp } from './stamps';

type Characters = Pick<PickGrid, 'box' | 'offset' | 'base' | 'slots'>;
type Px = readonly [x: number, y: number];
type LngLat = readonly [number, number];

/** What stands in the light. */
export type Stander = {
  /** Its middle, canvas px. */
  at: Px;
  /** How far it reaches from there some way (of length 1), px. */
  reach: (x: number, y: number) => number;
  /** How long its shadow is, for each px between it and the middle of the light. */
  long: number;
};

/** The light is held so high, m, and no shadow is longer than so many times the way to it. */
const HELD = { high: 2.5, most: 0.9 } as const;
const longOf = (high: number) => Math.min(HELD.most, high / HELD.high);
/** The poles in the street, higher than the light, and how thick, m; and where they stand. */
export const POLE = { long: HELD.most, thick: 0.25 } as const;
export const footOf = (fixture: StreetFixture) =>
  'base' in fixture ? fixture.base : fixture.kind === 'utility-pole' ? fixture.pole.at : undefined;
/** How long whoever this is has it, by about how high they are. */
export const shadowOf = ({ vehicle, kind, fowl }: VisibleAgent) =>
  longOf(vehicle ? 0.75 * VEHICLES[vehicle].width : kind === 'person' ? 1.7 : fowl ? 0.5 : 0.7);

/** How far a drawing reaches from its middle, by the characters it is made of. */
export const reachOf =
  ({ cols, rows, cells }: Stamp, [wide, tall]: Px): Stander['reach'] =>
  (x, y) => {
    let most = 0;
    for (let i = 0; i < cols * rows; i++)
      if (cells[i * 2 + 1]! > Role.clear)
        most = Math.max(
          most,
          ((i % cols) + 0.5 - cols / 2) * wide * x +
            (Math.floor(i / cols) + 0.5 - rows / 2) * tall * y,
        );
    return most + (Math.abs(x) * wide + Math.abs(y) * tall) / 4;
  };

/** A crown is over the light, but thin: how long its shadow is, m a m, past the crown itself. */
export const CROWN = 0.1;
/** The trees that a light at `at` reaches so far, m: where they stand, and how large their crowns are, m. */
export function treesNear(
  tiles: readonly TreeTile[],
  [lng, lat]: LngLat,
  reachM: number,
  tree: (at: LngLat, radius: number) => void,
) {
  for (const { tile, mesh } of tiles) {
    const { records } = mesh.trees ?? {};
    if (!records) continue;
    const { x, y } = lngLatToTile(tile, lng, lat);
    const unit = metersPerUnit(tile);
    const far = reachM / unit;
    if (Math.min(x, y) < -far || Math.max(x, y) > EXTENT + far) continue;
    for (let i = 0; i < records.length; i += TREE_STRIDE) {
      const [east, south] = [records[i]!, records[i + 1]!];
      if (Math.abs(east - x) < far && Math.abs(south - y) < far)
        tree(tileToLngLat(tile, { x: east, y: south }), records[i + 2]! * unit);
    }
  }
}

/**
 * The shadow of what stands in the light, row by row: from which character on, and how many. It gets
 * wider on its way, is never so thin that it has gaps, and ends where the light does.
 */
export function shade(
  { at: [lx, ly], reach }: Beam,
  { at: [x, y], reach: reaches, long }: Stander,
  { box: [wide, tall], offset, slots }: Characters,
  run: (col: number, row: number, count: number) => void,
) {
  const far = Math.hypot(x - lx, y - ly);
  if (far < 1 || far > reach) return;
  const [ux, uy] = [(x - lx) / far, (y - ly) / far];
  const thin = Math.max(Math.abs(uy) * wide, Math.abs(ux) * tall) / 2;
  const [left, right] = [Math.max(thin, reaches(uy, -ux)), Math.max(thin, reaches(-uy, ux))];
  // Past the ground that is kept clear round it.
  const end = reaches(ux, uy) + Math.abs(ux) * wide + Math.abs(uy) * tall + long * far;
  const wider = 1 + Math.min(1, end / far);
  const corners = [0, end].flatMap((along) =>
    [-left, right].map((side) => {
      const out = along ? side * wider : side;
      return [x + ux * along - uy * out, y + uy * along + ux * out] as const;
    }),
  );
  const span = (axis: 0 | 1) => {
    const places = corners.map((corner) => (corner[axis] + offset[axis]!) / [wide, tall][axis]!);
    const last = Math.min(slots[axis] - 1, Math.floor(Math.max(...places)));
    return [Math.max(0, Math.floor(Math.min(...places))), last] as const;
  };
  const [[west, east], [north, south]] = [span(0), span(1)];
  for (let row = north; row <= south; row++) {
    const cy = (row + 0.5) * tall - offset[1]!;
    let [from, count] = [0, 0];
    for (let col = west; col <= east; col++) {
      const cx = (col + 0.5) * wide - offset[0]!;
      const along = (cx - x) * ux + (cy - y) * uy;
      const side = ((cy - y) * ux - (cx - x) * uy) / (1 + Math.min(1, along / far));
      if (along < 0 || along > end || side < -left || side > right) continue;
      if (Math.hypot(cx - lx, cy - ly) > reach - wide) continue;
      if (!count++) from = col;
    }
    if (count) run(from, row, count);
  }
}

/** The reflectors at the back of a vehicle. */
export const REFLECTOR = 0xff3020;

/** Water: how many of its characters glitter in the middle of the light and along its rim, and how often others do, a second. */
const GLITTER = { middle: 0.08, rim: 0.015, rate: 3, glyphs: ['*', '+', '*', "'"] } as const;
export const GLINT = 0xc4e4ff;

/** The characters of the ground that glitter at `time`, s, if they are water. */
export function glints(
  { at: [lx, ly], reach }: Beam,
  { box: [wide, tall], offset, base, slots }: Characters,
  time: number,
  glint: (glyph: string, col: number, row: number) => void,
) {
  const [left, top] = [lx + offset[0]!, ly + offset[1]!];
  const last = Math.min(slots[1] - 1, Math.floor((top + reach) / tall));
  for (let row = Math.max(0, Math.floor((top - reach) / tall)); row <= last; row++) {
    const half = Math.sqrt(Math.max(0, reach ** 2 - ((row + 0.5) * tall - top) ** 2));
    const end = Math.min(slots[0] - 1, Math.floor((left + half) / wide - 0.5));
    for (let col = Math.max(0, Math.ceil((left - half) / wide - 0.5)); col <= end; col++) {
      const seed = cellHash((base[0]! + col) & 4095, (base[1]! + row) & 4095);
      // Each in its own time.
      const dice = sample(seed, Math.floor(time * GLITTER.rate + (seed & 255) / 256), 41);
      const out = Math.hypot((col + 0.5) * wide - left, (row + 0.5) * tall - top) / reach;
      const share = GLITTER.middle + (GLITTER.rim - GLITTER.middle) * out;
      if (dice < share)
        glint(GLITTER.glyphs[Math.floor((dice / share) * GLITTER.glyphs.length)]!, col, row);
    }
  }
}
