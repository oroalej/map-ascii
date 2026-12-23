/**
 * Gusts that cross the map (SPEC.md §4), the same ones for everything the wind moves: lawns, crowns,
 * fields, flags and washing lines (`gustGlsl`, twin of `gustAt`), and the birds a gust flushes.
 *
 * They are patches of moving air. The atlas adds up how far they have been carried (`carryGusts`),
 * so a wind that veers or drops only bends their way: laid out by the clock and today's direction
 * instead, far from the origin they would race, or run upwind.
 */
import { utilitySeed } from '@atlas/shared';
import { project } from '../camera';
import { SKY, skyNoise, type Meters, type skyAnchor } from './sky';
import type { WindNow } from './wind';
import type { CursorWind } from './cursor-wind';
import { FRONT } from './pointer';

export const GUST = {
  /** How far they are carried in a second by a wind of strength 1, m. */
  speed: 12,
  /**
   * Lattice cells in the sky's wrap, 30 m each. In a breeze a gust then passes a place four or five
   * times a minute, for three seconds or so, and is some 30 m across.
   */
  cells: 273,
  /** How far apart, across the wind, are the two samples that make a patch wider than deep, m. */
  spread: 13,
  /** The noise at a patch's rim, and at its crest. */
  rim: 0.66,
  crest: 0.86,
  purpose: utilitySeed('wind:gust'),
} as const;

/** The visitor's own gust (cursor-wind.ts) reaches this many characters round the pointer. */
export const STIR_REACH = 9;

/** How strong a gust is over a place, 0 in the lulls to 1 at its crest, `offset` along its way. */
export function gustAt(meters: Meters, offset: Meters, dir: Meters): number {
  const [x, y] = [meters[0] - offset[0], meters[1] - offset[1]];
  const [sx, sy] = [-dir[1] * GUST.spread, dir[0] * GUST.spread];
  const noise = Math.max(
    skyNoise([x + sx, y + sy], GUST.cells, GUST.purpose),
    skyNoise([x - sx, y - sy], GUST.cells, GUST.purpose),
  );
  const t = Math.max(0, Math.min(1, (noise - GUST.rim) / (GUST.crest - GUST.rim)));
  return t * t * (3 - 2 * t);
}

/**
 * Where the gusts are after `dt` seconds more of `wind`. It isn't wrapped with the sky, since waves
 * go by it at a pace of their own: a day of wind leaves it a float's few centimeters.
 */
export function carryGusts(offset: Meters, { dir, strength }: WindNow, dt: number): Meters {
  const far = Math.max(0, Math.min(SKY.maxDt, dt)) * strength * GUST.speed;
  return [offset[0] + dir[0] * far, offset[1] + dir[1] * far];
}

/**
 * What `gustGlsl` asks for. The visitor's gust comes in the cells' grid; the drawings count in
 * canvas px, in characters `box` px large.
 */
export function gustUniforms(
  {
    wind,
    gustOffset,
    cursorWind: stir,
  }: {
    wind: WindNow | null;
    gustOffset?: Meters | undefined;
    cursorWind?: CursorWind | undefined;
  },
  cell: { w: number; h: number },
  shift: { shiftX: number; shiftY: number },
  box: readonly [number, number],
) {
  const still = !stir || stir.strength <= 0;
  const along = still ? [1, 0] : [stir.dir[0], stir.dir[1] * stir.aspect];
  const length = Math.hypot(along[0]!, along[1]!) || 1;
  return {
    u_wind: wind?.strength ?? 0,
    u_windDir: wind?.dir ?? [1, 0],
    u_gustOffset: gustOffset ?? [0, 0],
    u_stir: still
      ? [0, 0, 0, 1]
      : [
          stir.at[0] * cell.w - shift.shiftX,
          stir.at[1] * cell.h - shift.shiftY,
          stir.strength,
          stir.roll ? stir.radius * cell.w : STIR_REACH * box[0],
        ],
    u_stirDir: [along[0]! / length, along[1]! / length],
    u_stirFront: stir?.roll ? FRONT - 1 : 0,
  };
}

/** Needs `cellHashGlsl` and `skyNoiseGlsl` before it, and `gustUniforms`. */
export const gustGlsl = /* glsl */ `
uniform float u_wind;          // how hard it blows: 0.25 in a calm, 0.7 in a breeze, 1.5 in a storm
uniform vec2 u_windDir;        // the way it blows: x east, y south
uniform vec2 u_gustOffset;     // how far the gusts have been carried, m
uniform vec4 u_stir;           // the visitor's own: where, canvas px, how hard, and its reach
uniform vec2 u_stirDir;
uniform float u_stirFront;     // how much narrower it is along its way than across: 0 for a round
// A gust over a place on the ground, m: 0 in the lulls, 1 at its crest.
float gustOver(vec2 meters) {
  vec2 side = vec2(-u_windDir.y, u_windDir.x) * ${GUST.spread}.0;
  float noise = 0.0;
  for (int i = 0; i < 2; i++)
    noise = max(noise, skyNoise(meters - u_gustOffset + (i == 0 ? side : -side), ${GUST.cells}, ${GUST.purpose}u));
  return smoothstep(${GUST.rim}, ${GUST.crest}, noise);
}
// Which way and how hard the air presses on what stands at a place, canvas px and m: 0 in a lull,
// and a length of 0.7 at the crest of a breeze's gust, of 1 at a gusty wind's.
vec2 pressAt(vec2 at, vec2 meters) {
  vec2 press = (u_wind > 0.0 ? u_wind * gustOver(meters) : 0.0) * u_windDir;
  if (u_stir.z > 0.0) {
    // Most of its round is hard enough to lay the grass over: it is soon past.
    vec2 off = (at - u_stir.xy) / u_stir.w;
    off += u_stirDir * dot(off, u_stirDir) * u_stirFront;
    press += u_stir.z * max(0.0, 1.0 - dot(off, off)) * u_stirDir;
  }
  return press;
}
`;

/** The gusts over a map whose sky hangs from `anchor`, for whoever has only a place's coordinates. */
export type CarriedGusts = {
  anchor: Pick<ReturnType<typeof skyAnchor>, 'point' | 'meters'>;
  offset: Meters;
};

/** How hard a gust blows at a place: `gustAt` in this `wind`. */
export function gustOverMap(
  { anchor, offset }: CarriedGusts,
  wind: Pick<WindNow, 'dir' | 'strength'>,
): (lng: number, lat: number) => number {
  return (lng, lat) => {
    if (wind.strength <= 0) return 0;
    const [x, y] = project(lng, lat, 0);
    const meters: Meters = [
      (x - anchor.point[0]) * anchor.meters,
      (y - anchor.point[1]) * anchor.meters,
    ];
    return wind.strength * gustAt(meters, offset, wind.dir);
  };
}
