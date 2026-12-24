/**
 * The drops of the rain, characters of their own over the map (SPEC.md §4). They are seen from
 * straight above: a drop that falls straight down is a dot where it lands, and only the wind makes a
 * stroke of it, which lies along the wind on the map. `dropsGlsl` is the shaders' twin of `dropOn`.
 */
import type { RainKind } from '@atlas/shared';
import { cellHash, type WindDir } from '../glyphs/select';
import { GUST } from './gusts';
import { RAINS } from './showers';
import { SKY, skyNoise, type Meters } from './sky';
import type { WindNow } from './wind';

/** What the drops of a kind of rain look like. */
type DropLook = {
  /**
   * How many of the map's characters a drop comes down on in each `turn` of s, 0–1, and how many
   * more under a gust: only a downpour comes in sheets.
   */
  share: number;
  sheets: number;
  turn: number;
  /** Seconds a drop takes from one character to the next, how many it is long, and how many it comes. */
  step: number;
  long: number;
  comes: readonly [calm: number, breeze: number, storm: number];
  /** How long it is seen where it has come down, s. */
  splash: number;
  /** What it falls as, or undefined for a stroke along the wind; and what it lands as, by its hash. */
  falls?: string;
  lands: string;
  /** Its color, 0–1, times the names' ink. */
  ink: readonly [number, number, number];
  /** Whether it falls in front of people and vehicles too: too little of it to hide them does not. */
  over: boolean;
};

export const DROP_LOOKS: Readonly<Record<RainKind, DropLook>> = {
  // So light that it hangs in the air, and goes where that goes.
  drizzle: {
    ...{ share: 0.13, sheets: 0, turn: 3, step: 0.35, long: 1, comes: [2, 3, 4], splash: 0.25 },
    ...{ falls: ',', lands: '.', ink: [0.62, 0.7, 0.8], over: false },
  },
  sunshower: {
    ...{ share: 0.05, sheets: 0, turn: 1.3, step: 0.06, long: 1, comes: [0, 1, 2], splash: 0.16 },
    ...{ falls: "'", lands: '*', ink: [1.05, 1, 0.84], over: false },
  },
  steady: {
    ...{ share: 0.3, sheets: 0.1, turn: 1.1, step: 0.07, long: 2, comes: [1, 2, 3], splash: 0.12 },
    ...{ lands: '.', ink: [0.7, 0.76, 0.84], over: true },
  },
  downpour: {
    ...{ share: 0.22, sheets: 0.5, turn: 0.8, step: 0.05, long: 3, comes: [2, 3, 4], splash: 0.07 },
    ...{ lands: 'o', ink: [0.84, 0.9, 0.96], over: true },
  },
};

/** The most characters any drop comes along the wind. */
const FARTHEST = Math.max(...Object.values(DROP_LOOKS).map(({ comes }) => Math.max(...comes)));

/** How a sheet of rain dims the map under it, and how wide one is at least, characters. */
export const SHEET = { dim: 0.3, wide: 14 } as const;

/** How much of the light a full rain takes from the map's colors (shaders/glyph.ts `rainOver`). */
export const RAIN_DIM = 0.22;

/** The letters a stroke along the wind can have, and the way down the wind from one of them to the next. */
const STROKES = [
  ['-', 1, 0],
  ['\\', 1, 1],
  ['|', 0, 1],
  ['/', -1, 1],
] as const;

/**
 * The stroke of a wind that blows along `dir` (x east, y south), and the step along it, characters: a
 * slanted letter unless it blows nearly straight along a row or a column.
 */
export function strokeOf([x, y]: WindDir): { glyph: string; step: readonly [number, number] } {
  const steep = (Math.atan2(Math.abs(y), Math.abs(x)) * 180) / Math.PI;
  const [glyph, dx, dy] = STROKES[steep < 14 ? 0 : steep > 78 ? 2 : x * y > 0 ? 1 : 3];
  // Down the wind, not up it.
  return { glyph, step: dx * x + dy * y < 0 ? [0 - dx, 0 - dy] : [dx, dy] };
}

/** The rain over the map in one frame. */
export type Drops = DropLook & {
  /** How many of its characters a drop comes, and the letter and the step of that. */
  far: number;
  stroke: string;
  along: readonly [number, number];
  /** `share` and `sheets` as hard as it rains now. */
  dense: number;
  gusts: number;
};

/**
 * The drops of a rain of this kind and strength in a wind. From far up, where a character is many
 * meters across, there are fewer, or they would hide the city.
 */
export function dropsOf(
  kind: RainKind,
  rain: number,
  wind: Pick<WindNow, 'dir' | 'strength'> | null,
  metersPerCharacter = 1,
): Drops {
  const look = DROP_LOOKS[kind];
  const blows = wind?.strength ?? 0;
  const { glyph, step } = strokeOf(wind?.dir ?? [0, 1]);
  const full =
    Math.min(1, rain / RAINS[kind].rain[0]) / (1 + Math.max(0, metersPerCharacter - 1) / 4);
  return {
    ...look,
    far: look.comes[blows < 0.4 ? 0 : blows < 1.1 ? 1 : 2],
    stroke: look.falls ?? glyph,
    along: step,
    dense: look.share * full,
    gusts: look.sheets * full * Math.min(1.3, Math.max(0.3, blows)),
  };
}

/** Where the sheets are: gusts as wide as they are on the ground, or wider from far up. */
export const sheetScale = (metersPerCharacter: number): number =>
  2 ** Math.max(0, Math.ceil(Math.log2((metersPerCharacter * SHEET.wide * GUST.cells) / SKY.wrap)));

/** How deep in a sheet a place is, 0–1. */
export function sheetAt([x, y]: Meters, offset: Meters, scale: number): number {
  const noise = skyNoise(
    [(x - offset[0]) / scale, (y - offset[1]) / scale],
    GUST.cells,
    GUST.purpose,
  );
  const t = Math.max(0, Math.min(1, (noise - 0.5) / 0.25));
  return t * t * (3 - 2 * t);
}

/** What of the rain is in character (`x`, `y`) of the map at `time`, under a sheet `deep` 0–1. */
export function dropOn(
  x: number,
  y: number,
  time: number,
  { dense, gusts, turn, step, long, far, splash, along, stroke, lands }: Drops,
  deep = 0,
): string | undefined {
  for (let k = 0; k <= far; k++) {
    const [tx, ty] = [x + k * along[0], y + k * along[1]];
    const hash = cellHash(tx, ty + 7919);
    const beat = time / turn + (hash & 1023) / 1024;
    const now = Math.floor(beat);
    // Of the places it could come down on, others each time.
    if ((cellHash(tx + now * 104729, ty) & 1023) / 1024 >= dense + gusts * deep) continue;
    const age = (beat - now) * turn;
    const behind = k - far + Math.floor(age / step);
    if (age < far * step) {
      if (behind >= 0 && behind < long) return stroke;
    } else if (k === 0 && age < far * step + splash) return lands;
  }
  return undefined;
}

/** Needs `cellHashGlsl` and `skyNoiseGlsl` before it, and `dropUniforms`. */
export const dropsGlsl = /* glsl */ `
uniform vec2 u_dense;          // how many characters have a drop, 0-1, and how many more under a sheet
uniform vec4 u_drop;           // s from one to the next, from character to character, and it is seen landed; how long
uniform ivec3 u_dropWay;       // the step down the wind, characters, and how many of them it comes
uniform ivec2 u_dropGlyphs;    // what it falls and lands as
uniform bool u_dropsOver;      // whether it falls in front of whoever moves
uniform vec4 u_sheets;         // where the first character of the screen is among the sheets, and a step
// How deep in a sheet of rain a character of the screen is, 0-1 (life/drops.ts sheetAt).
float sheetAt(ivec2 slot) {
  if (u_dense.y <= 0.0) return 0.0;
  return smoothstep(0.5, 0.75, skyNoise(u_sheets.xy + vec2(slot) * u_sheets.zw, ${GUST.cells}, ${GUST.purpose}u));
}
// What of the rain is in this character: a letter, or -1.
int dropOn(ivec2 slot, float deep) {
  if (u_dense.x <= 0.0) return -1;
  ivec2 site = (u_base + slot) & 4095;
  for (int k = 0; k <= u_dropWay.z && k <= ${FARTHEST}; k++) {
    ivec2 to = site + k * u_dropWay.xy;
    float beat = u_time / u_drop.x + float(cellHash(to + ivec2(0, 7919)) & 1023u) / 1024.0;
    float now = floor(beat), age = (beat - now) * u_drop.x, fall = float(u_dropWay.z) * u_drop.y;
    if (age >= fall + u_drop.z || (age >= fall && k > 0)) continue;
    if (float(cellHash(ivec2(to.x + int(now) * 104729, to.y)) & 1023u) / 1024.0 >= u_dense.x + u_dense.y * deep) continue;
    if (age >= fall) return u_dropGlyphs.y;
    int behind = k - u_dropWay.z + int(age / u_drop.y);
    if (behind >= 0 && behind < int(u_drop.w)) return u_dropGlyphs.x;
  }
  return -1;
}
`;
