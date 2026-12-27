import { localMetricProjection, placeLampSupports, type LitLine } from '@atlas/shared';
/**
 * Night lights (SPEC.md §4 "Life layer"), packed into the light texture the glyph pass lights for
 * the time of day (shaders/glyph.ts):
 * - streetlights: lamp posts along major and secondary roads and at their junctions, always at
 *   the roadside, evenly spaced on a world lattice. Placed in the tile worker (`placeTileLamps`)
 *   and put on the cell grid as pools of light and lamp heads (`packLights`). Some are out and
 *   some flicker.
 * - floodlights on landmarks (`packLights`, no head);
 * - moving vehicles' headlight beams (`packBeams`) and the candles, flashlights and lit wands people
 *   carry (`packCandles`, `packTorches`, `packWands`).
 * Pure, so it can be unit-tested.
 */
import type { TilePoint } from '../raster/geometry';
import { BEAM, CANDLE, FLOOD, STREETLIGHT, TORCH } from './config';
import { luxOf, POOLS, SEEN, seenOf } from './light-sources';
import { random } from './random';
import type { VisibleAgent } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';
import { CELL_TINTS, headlightLook } from './headlight-looks';
import { BRAKE_GLOW, FLASH_BEAM, flashLit } from './lamps';
import { hasTurnSignals } from './turn-signals';
import { ORDINARY_CLOCK } from './effect-clocks';
import { BEACON_LIGHT } from '../power/mark';

/**
 * What lights a cell: a streetlight lit, out, or flickering; a vehicle's headlight `beam`, a
 * `candle`, or a vendor cart's `bulb`, lit with the vehicles' own lamps; a landmark's
 * `flood`light; or an open `shop`.
 */
export const LampState = {
  working: 0,
  dead: 1,
  flicker: 2,
  beam: 3,
  candle: 4,
  flood: 5,
  shop: 6,
  bulb: 7,
} as const;
export type LampState = (typeof LampState)[keyof typeof LampState];

/**
 * The light of a lamp that comes on (power/wave.ts), by its tint: 1 the amber of one that warms up, 2
 * a pale one, and 3 the bluish white in which it starts. 0 is its own.
 */
export const LAMP_TINTS = [[1, 0.6, 0.2], [1, 0.84, 0.74], [0.55, 0.78, 1]]; // prettier-ignore
export const lampTintGlsl = /* glsl */ `
vec3 lampTint(vec3 own, int tint) {
  return ${LAMP_TINTS.map((color, i) => `tint == ${i + 1} ? vec3(${color.join(', ')}) : `).join('')}own;
}
`;

/** The color of headlights that aren't warm, in a chain of conditions: `g` is what the light texture has. */
export const headCellsGlsl = (g: string) =>
  CELL_TINTS.map(
    ({ seed, color }) => `: ${g} == ${lightByte(LampState.beam, seed)} ? vec3(${color.join(', ')})`,
  ).join(' ');

/** The seed of a lamp that works from now on: one that flickers has no tint in it (`lampTint`). */
export const tinted = ({ state, seed }: Pick<VisibleLamp, 'state' | 'seed'>) =>
  state === LampState.working ? seed : seed & 7;

/** A light's byte in the texture's G channel: its state (bits 0–2) and seed (3–7, 0–31). */
export const lightByte = (state: LampState, seed: number) => (state & 7) | ((seed & 31) << 3);

export { LAMP_STRIDE, LAMP_STYLES } from './geometry';

/** Floats per floodlight in a tile's `floods`: its center x, y and radius (tile units). */
export const FLOOD_STRIDE = 3;

/** Floats per shop in a tile's `shops`: center x, y, radius (tile units), 1 if it opens early, and its `WallBox`. */
export const SHOP_STRIDE = 9;

/** A seed for a place in the world (`x`, `y`, m), the same in every tile and at every zoom. */
export const placeSeed = (x: number, y: number): number =>
  (Math.imul(Math.round(x) | 0, 0x8da6b343) ^ Math.imul(Math.round(y) | 0, 0xd8163841)) >>> 0;

/**
 * A lamp's condition and flicker seed, from its place in the world (`x`, `y`, m), so it stays
 * the same on every visit, in every tile and at every zoom.
 */
export function lampCondition(x: number, y: number): { state: LampState; seed: number } {
  const h = placeSeed(x, y);
  const r = random(h)();
  const state =
    r < STREETLIGHT.dead
      ? LampState.dead
      : r < STREETLIGHT.dead + STREETLIGHT.flicker
        ? LampState.flicker
        : LampState.working;
  return { state, seed: (h >>> 8) & 31 };
}

export type { LitLine } from '@atlas/shared';

/**
 * Legacy lamp packing; shared placement retains the original ordering and arithmetic. `streets`
 * takes the street of each lamp, 0 where its line tells none.
 */
export function placeTileLamps(
  lines: readonly LitLine[],
  unitMeters: number,
  extent: number,
  origin: TilePoint = { x: 0, y: 0 },
  streets?: number[],
): number[] {
  const out: number[] = [];
  const inward = STREETLIGHT.reach / unitMeters;
  for (const { x, y, cx, cy, line } of placeLampSupports(lines, unitMeters, extent, origin)) {
    streets?.push(lines[line]!.street ?? 0);
    const toCenter = Math.hypot(cx - x, cy - y);
    const k = toCenter > 0 ? Math.min(1, inward / toCenter) : 0;
    const { state, seed } = lampCondition((origin.x + x) * unitMeters, (origin.y + y) * unitMeters);
    out.push(x, y, state, seed, x + (cx - x) * k, y + (cy - y) * k, cx, cy);
  }
  return out;
}

/**
 * A light to draw: where its head is (none for a floodlight), the road's center line beside it,
 * the center of its pool and points its radius east and north of that, and how it is.
 */
export type VisibleLamp = {
  /** Immutable zoom-zero pool centre and axis offsets for compact seasonal pools. */
  worldPool?: readonly [number, number, number, number];
  /** Seasonal fixtures provide their own glyph and need only the compact pool. */
  headless?: boolean;
  /** It is a lantern, or a lone lamp, which both hang low (life/light-sources.ts). */
  low?: true;
  lone?: true;
  /** The house that a shop shines out of: the way across its front, and half how wide and how deep it is, m. */
  box?: readonly [wayX: number, wayY: number, half: number, deep: number];
  /** What it is, if none of the city's own lamps (power.ts). */
  by?: 'work' | 'flare' | 'arc' | 'spark';
  /** It has a power of its own, which no brownout takes (power.ts). */
  own?: true;
  lng: number;
  lat: number;
  center: [number, number];
  pool: [number, number];
  east: [number, number];
  north: [number, number];
  state: LampState;
  /** Of a streetlight that works only the lowest three bits; the two above are its tint, `lampTint`. */
  seed: number;
  /** The street it comes on with, if any, and how far it has come on, 0-1 (power/wave.ts); all without. */
  street?: number;
  level?: number;
};

export type LightGrid = {
  cols: number;
  rows: number;
  world?: readonly [number, number, number, number];
  /** A point's position on the grid, in fractional cells (passes.ts `GridPlacement.toCell`). */
  toCell: (lng: number, lat: number) => [number, number];
};

/**
 * A lamp's head stands at least this many cells from its road's center line, so zoomed out, where
 * the road is a line of cells, it shows beside the road rather than on it.
 */
export const SIDE_CELLS = 1.5;

/** At most this many cells per pool: a streetlight has 165,000 at the closest zoom, 45 degrees north. */
const MAX_POOL_CELLS = 180_000;

/**
 * A pool of light centered at (`cx`, `cy`) (cells), `rx` by `ry` cells across, `strength` at its
 * brightest (0–1), over `out`, for what is no lamp: floodlit walls, and flames and flashlights, which the
 * eye sees farther than a lamp's light where it is dark. It takes a cell where it is brighter than what is there, and
 * claims the ring just outside it (A) if nothing else has, so the filtered pool's rim takes its
 * light's state. Lamp heads keep theirs.
 */
function pool(
  out: Uint8Array,
  grid: LightGrid,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  strength: number,
  g: number,
  clocks?: (cell: number, token: number) => void,
  clock = ORDINARY_CLOCK,
  touched?: (cell: number) => void,
) {
  const { cols, rows } = grid;
  const c0 = Math.max(0, Math.floor(cx - rx) - 1);
  const c1 = Math.min(cols - 1, Math.floor(cx + rx) + 1);
  const r0 = Math.max(0, Math.floor(cy - ry) - 1);
  const r1 = Math.min(rows - 1, Math.floor(cy + ry) + 1);
  if (c1 < c0 || r1 < r0 || (c1 - c0 + 1) * (r1 - r0 + 1) > MAX_POOL_CELLS) return;
  // A zoom casts every pool anew, so there are no `Math.hypot` and powers in here: both are slow.
  for (let r = r0; r <= r1; r++) {
    const down = ((r + 0.5 - cy) / ry) ** 2;
    for (let c = c0; c <= c1; c++) {
      const across = (c + 0.5 - cx) / rx;
      const d = Math.sqrt(across * across + down);
      const at = (r * cols + c) * 4;
      const head = out[at + 2] !== 0;
      if (d >= 1) {
        if (!head && out[at + 3] === 0) {
          touched?.(at / 4);
          out[at + 1] = g;
          clocks?.(at / 4, clock);
          out[at + 3] = 255;
        }
        continue;
      }
      const value = Math.round(255 * strength * (1 - d) * Math.sqrt(1 - d));
      if (value <= out[at]!) continue;
      // Under a head the pool still shines, but the cell keeps the head's light.
      out[at] = value;
      if (head) continue;
      if (out[at + 3] === 0) touched?.(at / 4);
      out[at + 1] = g;
      clocks?.(at / 4, clock);
      out[at + 3] = 255;
    }
  }
}

/** How much light a texel means, lux (light-sources.ts `luxOf`), and the texel for so much. */
const LUX = Float32Array.from({ length: 256 }, (_, i) => luxOf(i / 255));
const texelOf = (lux: number) => Math.round(255 * seenOf(lux));
/** Where the light of a frame's lamps is added up, and how much the strongest gives each cell. */
type Sums = { all: Float32Array; most: Float32Array };
const sums = new WeakMap<Uint8Array, Sums>();
const cleanSums = (out: Uint8Array): Sums => {
  let own = sums.get(out);
  if (own) for (const one of [own.all, own.most]) one.fill(0);
  else sums.set(out, (own = { all: new Float32Array(out.length / 4), most: new Float32Array(out.length / 4) })); // prettier-ignore
  return own;
};

/**
 * The light of a lamp on the ground round (`cx`, `cy`) (cells), as much as `groundLight`
 * (light-sources.ts) has it: seen as far as `rx` by `ry` cells, and hung `rise` of that high. What it adds goes
 * to `add`, lux; just outside, 0. A shop's begins at the walls of its `box`, of which `reach` m are as far as it is seen.
 */
export function shed(
  { cols, rows }: Pick<LightGrid, 'cols' | 'rows'>,
  [cx, cy, rx, ry]: readonly [number, number, number, number],
  rise: number,
  add: (cell: number, lux: number) => void,
  box?: VisibleLamp['box'],
  reach = 1,
) {
  const [wayX, wayY, half, deep] = box ?? NO_BOX;
  const more = 1 + (half + deep) / reach;
  const c0 = Math.max(0, Math.floor(cx - rx * more) - 1);
  const c1 = Math.min(cols - 1, Math.floor(cx + rx * more) + 1);
  const r0 = Math.max(0, Math.floor(cy - ry * more) - 1);
  const r1 = Math.min(rows - 1, Math.floor(cy + ry * more) + 1);
  if (c1 < c0 || r1 < r0) return;
  // As far as it is seen it gives `SEEN.from`. A zoom casts every pool anew, so there are no powers in here.
  const [up, most] = [rise * rise, SEEN.from * (1 + rise * rise) ** 1.5];
  for (let r = r0; r <= r1; r++) {
    const down = (r + 0.5 - cy) / ry;
    for (let c = c0; c <= c1; c++) {
      const across = (c + 0.5 - cx) / rx;
      let square: number;
      if (box) {
        const [x, y] = [across * reach, down * reach];
        const wide = Math.max(0, Math.abs(x * wayY - y * wayX) - half);
        const far = Math.max(0, Math.abs(x * wayX + y * wayY) - deep);
        square = (wide * wide + far * far) / (reach * reach);
      } else square = across * across + down * down;
      const slope = square + up;
      add(r * cols + c, square < 1 ? most / (slope * Math.sqrt(slope)) : 0);
    }
  }
}
const NO_BOX = [0, 0, 0, 0] as const;

/** Adds such a light to what is packed already: where it is the brightest there, the cell is its own. */
export function shedOver(
  out: Uint8Array,
  grid: Pick<LightGrid, 'cols' | 'rows'>,
  at: readonly [number, number, number, number],
  rise: number,
  strength: number,
  g: number,
  clocks?: (cell: number, token: number) => void,
) {
  shed(grid, at, rise, (cell, lux) => {
    const i = cell * 4;
    const [was, more] = [LUX[out[i]!]!, lux * strength];
    if (more > 0) out[i] = Math.max(out[i]!, texelOf(was + more));
    // Under a head it still shines, but the cell keeps the head's light.
    if (out[i + 2] || (more > 0 ? more <= was : out[i + 3])) return;
    out[i + 1] = g;
    out[i + 3] = 255;
    clocks?.(cell, ORDINARY_CLOCK);
  });
}

const candleBatches = new WeakMap<
  Uint8Array,
  {
    texels: Uint8Array;
    cells: number[];
    touch: (cell: number) => void;
  }
>();

/**
 * Pack `lamps` into `out` (cols × rows × 4 bytes, cleared first): per cell, the pool of light
 * (R, 0–255, brightest at its center), the light whose pool is strongest there (G,
 * `lightByte`), 255 in B under a streetlight's head, which stands at least `SIDE_CELLS` from its
 * road's center line, and 255 in A where a light claims the cell (its pool, a cell's ring around
 * it, since the glyph pass filters the pool across cells, and its head). A lamp that is out casts
 * no pool; a floodlight has no head. In B a brownout has marks of its own (power/mark.ts). Returns
 * how many heads landed on the grid.
 */
export function packLights(
  out: Uint8Array,
  grid: LightGrid,
  lamps: readonly VisibleLamp[],
): number {
  out.fill(0);
  const { cols, rows, toCell } = grid;
  // Heads first, so pools leave them be.
  let drawn = 0;
  for (const lamp of lamps) {
    if (lamp.headless || lamp.state === LampState.flood || lamp.state === LampState.shop) continue;
    let [hx, hy] = toCell(lamp.lng, lamp.lat);
    const [mx, my] = toCell(...lamp.center);
    const side = Math.hypot(hx - mx, hy - my);
    if (side > 0 && side < SIDE_CELLS) {
      hx = mx + ((hx - mx) / side) * SIDE_CELLS;
      hy = my + ((hy - my) / side) * SIDE_CELLS;
    }
    const col = Math.floor(hx);
    const row = Math.floor(hy);
    if (col < 0 || row < 0 || col >= cols || row >= rows) continue;
    const at = (row * cols + col) * 4;
    out[at + 1] = lightByte(lamp.state, lamp.seed);
    out[at + 2] = 255;
    out[at + 3] = 255;
    drawn++;
  }
  let batch: ReturnType<typeof candleBatches.get>;
  const flush = () => {
    if (!batch?.cells.length) return;
    for (const cell of batch.cells) {
      const at = cell * 4;
      if (batch.texels[at]! > out[at]!) {
        out[at] = batch.texels[at]!;
        if (!out[at + 2]) {
          out[at + 1] = batch.texels[at + 1]!;
          out[at + 3] = 255;
        }
      } else if (!out[at + 2] && !out[at + 3]) {
        out[at + 1] = batch.texels[at + 1]!;
        out[at + 3] = 255;
      }
      batch.texels.fill(0, at, at + 4);
    }
    batch.cells.length = 0;
  };
  // Lamps add up, however many shine on a cell, and the strongest of them has it.
  const sum = cleanSums(out);
  let shines = false;
  /** Puts what is added up so far into the texels, for a floodlit wall and a candle to be seen beside it. */
  const settle = () => {
    if (!shines) return;
    shines = false;
    for (let cell = 0; cell < sum.all.length; cell++) {
      const lux = sum.all[cell]!;
      if (lux) out[cell * 4] = Math.max(out[cell * 4]!, texelOf(lux));
    }
  };
  for (const lamp of lamps) {
    if (lamp.state === LampState.dead) continue;
    const candle = lamp.headless && lamp.state === LampState.candle;
    if (candle) settle();
    else flush();
    let cx: number, cy: number, rx: number, ry: number;
    if (candle && lamp.worldPool && grid.world) {
      const [sx, sy, ox, oy] = grid.world;
      cx = lamp.worldPool[0] * sx - ox;
      cy = lamp.worldPool[1] * sy - oy;
      rx = Math.max(1, lamp.worldPool[2] * sx);
      ry = Math.max(1, lamp.worldPool[3] * sy);
    } else {
      [cx, cy] = toCell(...lamp.pool);
      const [ex, ey] = toCell(...lamp.east);
      const [nx, ny] = toCell(...lamp.north);
      rx = Math.max(1, Math.hypot(ex - cx, ey - cy));
      ry = Math.max(1, Math.hypot(nx - cx, ny - cy));
    }
    // At least a cell, so the pool still shows when zoomed out.
    const wide = lamp.box ? 1 + (lamp.box[2] + lamp.box[3]) / POOLS.shop.reach : 1;
    if (cx + wide * rx + 2 < 0 || cy + wide * ry + 2 < 0 || cx - wide * rx - 2 >= cols || cy - wide * ry - 2 >= rows) continue; // prettier-ignore
    const g = lightByte(lamp.state, lamp.seed);
    const soft = candle || lamp.state === LampState.flood || lamp.state === LampState.candle;
    if (!soft) {
      const shop = lamp.state === LampState.shop;
      const { rise, reach } = POOLS[shop ? 'shop' : lamp.low ? 'lantern' : lamp.lone ? 'lone' : 'streetlight']; // prettier-ignore
      const level = lamp.level ?? 1;
      shines = true;
      shed(
        grid,
        [cx, cy, rx, ry],
        rise,
        (cell, lux) => {
          const at = cell * 4;
          const own = lux * level;
          sum.all[cell]! += own;
          if (out[at + 2] || (own > 0 ? own <= sum.most[cell]! : out[at + 3])) return;
          sum.most[cell] = own;
          out[at + 1] = g;
          out[at + 3] = 255;
        },
        lamp.box,
        reach,
      );
      continue;
    }
    const strength = lamp.state === LampState.flood ? FLOOD.strength : (lamp.level ?? 1);
    if (candle) {
      if (!batch) {
        batch = candleBatches.get(out);
        if (!batch) {
          const cells: number[] = [];
          batch = { texels: new Uint8Array(out.length), cells, touch: (cell) => cells.push(cell) };
          candleBatches.set(out, batch);
        }
      }
      pool(batch.texels, grid, cx, cy, rx, ry, strength, g, undefined, ORDINARY_CLOCK, batch.touch);
    } else {
      settle();
      pool(out, grid, cx, cy, rx, ry, strength, g);
    }
  }
  settle();
  flush();
  return drawn;
}

/** A beam shorter than this many cells (zoomed out) isn't cast. */
const MIN_BEAM_CELLS = 2;

type CachedCone = {
  revision: number;
  vehicle?: CraftType;
  lng: number;
  lat: number;
  aheadLng: number;
  aheadLat: number;
  sideLng: number;
  sideLat: number;
  cast: boolean;
  ready: boolean;
  count: number;
  offsets: Int32Array;
  values: Uint8Array;
};
/** Bounded by the current actor array; retains only numbers, never workers or mover graphs. */
export type ConePackingScratch = {
  revision: number;
  toCell?: LightGrid['toCell'];
  /**
   * The projection the cones were cast in: the window's scale and origin (`LightGrid.world`)
   * when known, so an in-margin pan's new placement wrapper keeps them.
   */
  world?: readonly [number, number, number, number];
  cols: number;
  rows: number;
  direction?: 1 | -1;
  cone?: Readonly<{ length: number; spread: number; strength: number }>;
  entries: (CachedCone | undefined)[];
};
export const createConePackingScratch = (): ConePackingScratch => ({
  revision: 0,
  cols: 0,
  rows: 0,
  entries: [],
});

function prepareCones(
  scratch: ConePackingScratch | undefined,
  grid: LightGrid,
  count: number,
  direction: 1 | -1,
  cone: Readonly<{ length: number; spread: number; strength: number }>,
) {
  if (!scratch) return;
  const world = grid.world;
  const sameProjection = world
    ? !!scratch.world && world.every((value, i) => value === scratch.world![i])
    : scratch.toCell === grid.toCell && !scratch.world;
  if (
    !sameProjection ||
    scratch.cols !== grid.cols ||
    scratch.rows !== grid.rows ||
    scratch.direction !== direction ||
    scratch.cone !== cone
  ) {
    scratch.revision++;
    scratch.toCell = grid.toCell;
    scratch.world = world && [...world];
    scratch.cols = grid.cols;
    scratch.rows = grid.rows;
    scratch.direction = direction;
    scratch.cone = cone;
  }
  if (scratch.entries.length > count) scratch.entries.length = count;
}

function cachedCone(
  out: Uint8Array,
  grid: LightGrid,
  agent: VisibleAgent,
  direction: 1 | -1,
  cone: Readonly<{ length: number; spread: number; strength: number }>,
  minCells: number,
  g: number,
  scratch: ConePackingScratch | undefined,
  index: number,
): boolean {
  if (!scratch || !agent.ahead || !agent.side)
    return packCone(out, grid, agent, direction, cone, minCells, g);
  let cached = scratch.entries[index];
  if (
    cached &&
    cached.revision === scratch.revision &&
    cached.vehicle === agent.vehicle &&
    cached.lng === agent.lng &&
    cached.lat === agent.lat &&
    cached.aheadLng === agent.ahead[0] &&
    cached.aheadLat === agent.ahead[1] &&
    cached.sideLng === agent.side[0] &&
    cached.sideLat === agent.side[1]
  ) {
    if (!cached.ready) {
      cached.count = 0;
      cached.cast = packCone(out, grid, agent, direction, cone, minCells, g, cached);
      cached.ready = true;
      return cached.cast;
    }
    for (let i = 0; i < cached.count; i++) {
      const at = cached.offsets[i]!,
        value = cached.values[i]!;
      if (out[at + 2] !== 0 || value <= out[at]!) continue;
      out[at] = value;
      out[at + 1] = g;
      out[at + 3] = 255;
    }
    return cached.cast;
  }
  if (!cached)
    scratch.entries[index] = cached = {
      revision: -1,
      lng: 0,
      lat: 0,
      aheadLng: 0,
      aheadLat: 0,
      sideLng: 0,
      sideLat: 0,
      cast: false,
      ready: false,
      count: 0,
      offsets: new Int32Array(0),
      values: new Uint8Array(0),
    };
  cached.revision = scratch.revision;
  cached.vehicle = agent.vehicle;
  cached.lng = agent.lng;
  cached.lat = agent.lat;
  cached.aheadLng = agent.ahead[0];
  cached.aheadLat = agent.ahead[1];
  cached.sideLng = agent.side[0];
  cached.sideLat = agent.side[1];
  cached.ready = false;
  cached.count = 0;
  // Moving poses retain their metadata, but use the cheap competing-light early-out.
  cached.cast = packCone(out, grid, agent, direction, cone, minCells, g);
  return cached.cast;
}

/**
 * Headlight beams (config.ts `BEAM`) over the light texels `packLights` wrote: from the front of
 * each moving vehicle, a cone about `BEAM.length` m ahead, by its own lamps (headlight-looks.ts),
 * that widens from the vehicle's width, fading along and across it. A beam takes a cell where it is brighter than the pool there, marked
 * `LampState.beam`; lamp heads keep theirs. Parked vehicles cast none, and one that blinks its
 * lights a brighter one, `FLASH_BEAM`. Returns how many beams were cast.
 */
export function packBeams(
  out: Uint8Array,
  grid: LightGrid,
  agents: readonly VisibleAgent[],
  scratch?: ConePackingScratch,
): number {
  prepareCones(scratch, grid, agents.length, 1, BEAM);
  const flash = lightByte(LampState.beam, FLASH_BEAM.seed);
  let cast = 0;
  for (let i = 0; i < agents.length; i++) {
    const agent = agents[i]!;
    if (agent.kind !== 'vehicle' || agent.parked || agent.dim || !agent.vehicle) continue;
    if (flashLit(agent.flash)) {
      if (packCone(out, grid, agent, 1, FLASH_BEAM, MIN_BEAM_CELLS, flash)) cast++;
      continue;
    }
    const { beam } = headlightLook(agent);
    const g = lightByte(LampState.beam, beam.seed);
    if (cachedCone(out, grid, agent, 1, beam, MIN_BEAM_CELLS, g, scratch, i)) cast++;
  }
  return cast;
}

/**
 * Rear light only from vehicles that brake, red, or back up, as white as their beams, and are admitted as
 * detailed stamps in this same frame.
 */
export function packBrakeGlow(
  out: Uint8Array,
  grid: LightGrid,
  agents: readonly VisibleAgent[],
  stampedVehicles: Uint8Array,
  scratch?: ConePackingScratch,
): number {
  prepareCones(scratch, grid, agents.length, -1, BRAKE_GLOW);
  const [red, white] = [BRAKE_GLOW.seed, 0].map((seed) => lightByte(LampState.beam, seed));
  let cast = 0;
  for (let i = 0; i < agents.length; i++) {
    const agent = agents[i]!;
    const lamps = agent.lamps?.kind;
    if (
      !stampedVehicles[i] ||
      agent.kind !== 'vehicle' ||
      agent.parked ||
      !hasTurnSignals(agent.vehicle) ||
      (lamps !== 'brake' && lamps !== 'reverse')
    )
      continue;
    const g = lamps === 'brake' ? red! : white!;
    if (cachedCone(out, grid, agent, -1, BRAKE_GLOW, BRAKE_GLOW.minCells, g, scratch, i)) cast++;
  }
  return cast;
}

/** The same bounded, world-metre cone geometry for headlights and rear brake glow. */
function packCone(
  out: Uint8Array,
  grid: LightGrid,
  agent: VisibleAgent,
  direction: 1 | -1,
  cone: Readonly<{ length: number; spread: number; strength: number }>,
  minCells: number,
  g: number,
  cached?: CachedCone,
): boolean {
  const { cols, rows, toCell } = grid;
  if (!agent.vehicle || !agent.ahead || !agent.side) return false;
  const spec = VEHICLES[agent.vehicle];
  const [px, py] = toCell(agent.lng, agent.lat);
  const [qx, qy] = toCell(...agent.ahead);
  const [rx, ry] = toCell(...agent.side);
  // A meter forward and a meter to the right, in cells.
  const ax = direction * (qx - px);
  const ay = direction * (qy - py);
  const sx = rx - px;
  const sy = ry - py;
  const det = ax * sy - ay * sx;
  if (Math.abs(det) < 1e-9 || Math.hypot(ax, ay) * cone.length < minCells) return false;
  const half = spec.width / 2;
  const wide = half + cone.length * cone.spread;
  // The front (direction 1) or rear (-1), where the cone starts.
  const fx = px + (ax * spec.length) / 2;
  const fy = py + (ay * spec.length) / 2;
  const ex = fx + ax * cone.length;
  const ey = fy + ay * cone.length;
  const xs = [fx + sx * half, fx - sx * half, ex + sx * wide, ex - sx * wide];
  const ys = [fy + sy * half, fy - sy * half, ey + sy * wide, ey - sy * wide];
  const c0 = Math.max(0, Math.floor(Math.min(...xs)));
  const c1 = Math.min(cols - 1, Math.floor(Math.max(...xs)));
  const r0 = Math.max(0, Math.floor(Math.min(...ys)));
  const r1 = Math.min(rows - 1, Math.floor(Math.max(...ys)));
  if (c1 < c0 || r1 < r0 || (c1 - c0 + 1) * (r1 - r0 + 1) > MAX_POOL_CELLS) return false;
  const peakValue = Math.round(255 * cone.strength);
  // Walk perpendicular to the axis along which depth changes. Cardinal cones reuse their
  // exact depth/width/falloff; diagonal cones still evaluate the original metre arithmetic.
  const columnsFirst = sx === 0;
  const outer0 = columnsFirst ? c0 : r0,
    outer1 = columnsFirst ? c1 : r1;
  const inner0 = columnsFirst ? r0 : c0,
    inner1 = columnsFirst ? r1 : c1;
  const outerPoints = columnsFirst ? xs : ys,
    innerPoints = columnsFirst ? ys : xs;
  let previousForward = NaN,
    limit = 0,
    intensity = 0;
  const length = cone.length,
    spread = cone.spread,
    peak = cone.strength;
  for (let outer = outer0; outer <= outer1; outer++) {
    // Clip each scanline to the convex cone, with a one-cell safety margin. The original
    // inverse-metre checks below remain authoritative, including at boundaries and clips.
    const scan = outer + 0.5;
    let low = Infinity,
      high = -Infinity;
    for (let edge = 0; edge < 4; edge++) {
      const end = edge === 0 ? 1 : edge === 1 ? 3 : edge === 2 ? 0 : 2;
      const a = outerPoints[edge]!,
        b = outerPoints[end]!;
      if (scan < Math.min(a, b) - 1e-7 || scan > Math.max(a, b) + 1e-7) continue;
      if (a === b) {
        low = Math.min(low, innerPoints[edge]!, innerPoints[end]!);
        high = Math.max(high, innerPoints[edge]!, innerPoints[end]!);
      } else {
        const crossing =
          innerPoints[edge]! + ((scan - a) * (innerPoints[end]! - innerPoints[edge]!)) / (b - a);
        low = Math.min(low, crossing);
        high = Math.max(high, crossing);
      }
    }
    const first = Math.max(inner0, Math.floor(low) - 1);
    const last = Math.min(inner1, Math.ceil(high) + 1);
    for (let inner = first; inner <= last; inner++) {
      const c = columnsFirst ? outer : inner,
        r = columnsFirst ? inner : outer;
      const at = (r * cols + c) * 4;
      // A brighter pool cannot lose to this cone, even at its peak. Avoid its geometry/falloff.
      if (!cached && (out[at + 2] !== 0 || out[at]! >= peakValue)) continue;
      // The cell's center in meters ahead of the front and to the right of the center line.
      const dx = c + 0.5 - fx;
      const dy = r + 0.5 - fy;
      const forward = (dx * sy - dy * sx) / det;
      const right = (ax * dy - ay * dx) / det;
      if (forward <= 0 || forward >= length) continue;
      if (forward !== previousForward) {
        previousForward = forward;
        limit = half + forward * spread;
        const fade = 1 - forward / length;
        intensity = peak * (direction === 1 ? fade ** 1.2 : fade * fade);
      }
      if (Math.abs(right) >= limit) continue;
      const strength = intensity * (1 - (right / limit) ** 2);
      const value = Math.round(255 * strength);
      if (cached && value > 0) {
        if (cached.count === cached.offsets.length) {
          const capacity = Math.min(MAX_POOL_CELLS, Math.max(32, cached.count * 2));
          const offsets = new Int32Array(capacity),
            values = new Uint8Array(capacity);
          offsets.set(cached.offsets);
          values.set(cached.values);
          cached.offsets = offsets;
          cached.values = values;
        }
        cached.offsets[cached.count] = at;
        cached.values[cached.count++] = value;
      }
      if (out[at + 2] !== 0 || value <= out[at]!) continue;
      out[at] = value;
      out[at + 1] = g;
      out[at + 3] = 255;
    }
  }
  return true;
}

/**
 * The candles people carry (config.ts `CANDLE`), each a small flickering pool, over the light
 * texels: a crowd of them runs together into a river of light. Vendors' carts carry a bulb
 * (light-sources.ts `cart`), and a boat that fishes at night a lamp (`boat`), whose light is
 * white, lies on the water and holds still, as a floodlight's does. `cellsPerMeter` sizes them (the
 * view's scale at its center). Returns how many were lit.
 */
export function packCandles(
  out: Uint8Array,
  grid: LightGrid,
  agents: readonly VisibleAgent[],
  cellsPerMeter: number,
  clocks?: (cell: number, token: number) => void,
): number {
  // At least a cell and a half, so a crowd's candles still read zoomed out.
  const radius = Math.max(1.5, CANDLE.radius * cellsPerMeter);
  let lit = 0;
  const bulb = Math.max(1, POOLS.cart.reach * cellsPerMeter);
  agents.forEach((agent, i) => {
    if (agent.lantern) {
      if (packLantern(out, grid, agent, agent.lantern, clocks)) lit++;
      return;
    }
    const cart = agent.kind === 'person' && agent.vehicle === 'cart';
    const peddler = agent.kind === 'person' ? (agent.peddler?.lamp ?? 0) : 0;
    if (!agent.candle && !cart && !peddler) return;
    const r = agent.candle ? radius : bulb;
    const [cx, cy] = grid.toCell(agent.lng, agent.lat);
    if (cx < -r || cy < -r || cx > grid.cols + r || cy > grid.rows + r) return;
    if (agent.candle) {
      pool(
        out,
        grid,
        cx,
        cy,
        r,
        r,
        CANDLE.strength,
        lightByte(LampState.candle, agent.candleSeed ?? i),
        clocks,
        agent.effectClock ?? ORDINARY_CLOCK,
      );
    } else {
      const g = lightByte(LampState.bulb, i);
      shedOver(out, grid, [cx, cy, r, r], POOLS.cart.rise, peddler || 1, g, clocks);
    }
    lit++;
  });
  return lit;
}

/** A boat's lamp, where it hangs, as round on the ground as it is; at least a cell and a half. */
function packLantern(
  out: Uint8Array,
  grid: LightGrid,
  { lng, lat, ahead = [lng, lat], drawSeed = 0 }: VisibleAgent,
  { ahead: far, glow }: NonNullable<VisibleAgent['lantern']>,
  clocks?: (cell: number, token: number) => void,
): boolean {
  if (glow <= 0) return false;
  const at: [number, number] = [lng + (ahead[0] - lng) * far, lat + (ahead[1] - lat) * far];
  const [cx, cy] = grid.toCell(...at);
  const [ex, ny] = grid.toCell(
    ...localMetricProjection(at).from([POOLS.boat.reach, POOLS.boat.reach]),
  );
  const [rx, ry] = [Math.max(1.5, Math.abs(ex - cx)), Math.max(1.5, Math.abs(ny - cy))];
  if (cx < -rx || cy < -ry || cx > grid.cols + rx || cy > grid.rows + ry) return false;
  const g = lightByte(LampState.flood, drawSeed);
  shedOver(out, grid, [cx, cy, rx, ry], POOLS.boat.rise, glow, g, clocks);
  return true;
}

/**
 * What tells a flashlight's beam from a vehicle's lights (seed 0, `BRAKE_GLOW`, `FLASH_BEAM`), and its color,
 * paler than any lamp's.
 */
export const TORCH_LIGHT = { seed: 2, color: [0.85, 0.95, 1] } as const;

/** The lit wand of a traffic enforcer: so far before them as they halt a street, m, and a small pool. */
export const WAND = { ahead: 1.5, radius: 3, strength: 0.6 } as const;

/**
 * What the lit wands of enforcers (life/enforcers.ts) throw on the street: the amber of the crew's
 * truck (power/mark.ts), but it holds still, whatever their arms do. It keeps the dark of a brownout
 * off that ground, whose characters `WANDLIGHT` colors (drawings/movers/lights.ts). And a checkpoint's
 * floodlight, where there are officers with one.
 */
export function packWands(
  out: Uint8Array,
  grid: LightGrid,
  agents: readonly VisibleAgent[],
  cellsPerMeter: number,
  clocks?: (cell: number, token: number) => void,
) {
  const r = Math.max(1.5, WAND.radius * cellsPerMeter);
  for (const { wand, work, lng, lat, ahead, works } of agents) {
    if (works?.kind === 'floodlight') {
      const wide = Math.max(2, POOLS.stand.reach * cellsPerMeter);
      const g = lightByte(LampState.flood, 0);
      shedOver(out, grid, [...grid.toCell(lng, lat), wide, wide], POOLS.stand.rise, 1, g, clocks);
    }
    if (!wand) continue;
    let [x, y] = grid.toCell(lng, lat);
    if (work === 'halt' && ahead) {
      const [ax, ay] = grid.toCell(...ahead);
      x += (ax - x) * WAND.ahead;
      y += (ay - y) * WAND.ahead;
    }
    const g = lightByte(LampState.beam, BEACON_LIGHT.seed);
    pool(out, grid, x, y, r, r, WAND.strength, g, clocks);
  }
}

/** The flashlights people carry in a brownout (config.ts `TORCH`), pale on the ground before them. */
export function packTorches(
  out: Uint8Array,
  grid: LightGrid,
  agents: readonly VisibleAgent[],
  cellsPerMeter: number,
  clocks?: (cell: number, token: number) => void,
) {
  const g = lightByte(LampState.beam, TORCH_LIGHT.seed);
  for (const { torch, lng, lat, ahead } of agents) {
    if (!torch || !ahead) continue;
    const [x, y] = grid.toCell(lng, lat);
    const [ax, ay] = grid.toCell(...ahead);
    for (const at of TORCH) {
      const r = Math.max(1, at.radius * cellsPerMeter);
      const [cx, cy] = [x + (ax - x) * at.ahead, y + (ay - y) * at.ahead];
      pool(out, grid, cx, cy, r, r, at.strength, g, clocks);
    }
  }
}
