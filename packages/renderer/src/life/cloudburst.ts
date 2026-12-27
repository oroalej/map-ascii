/**
 * Rain at one place: what falls under a little cloud the visitor made (touch/cloud.ts), and the wet
 * ground it leaves (SPEC.md §4 "Holds"). The drawings read it with `showerGlsl`, and whoever lives
 * there goes by its twin `showerOver`, beside the city's own rain (rain.ts).
 */
import type { DrawingFrame } from '../drawings/frame';
import { EXTENT, lngLatToTile } from '../raster/tile-space';
import type { TileId } from '../tiles';
import { frontGlsl, frontUniforms } from './rain-front';

/** 0-1 each: how hard it rains there now, and how wet the ground is. */
type Falls = { rain: number; wet: number };
export type Cloudburst = Falls & {
  id: number;
  /** [lng, lat] */
  at: readonly [number, number];
  radiusM: number;
};
/** The same in a tile's own units. */
export type TileShower = Falls & { id: number; x: number; y: number; reach: number };

/** The drawings know no more at once: where it rains, and the rounds that are still wet. */
export const MOST_BURSTS = 6;
/** How soon it is at its full from the rim in. */
const RIM = 2.5;

/** Whoever runs for cover from one is no further from it than this, m. */
const NEAR_M = 100;
/** Those a tile's people may know of, `perMeter` of its units to a meter. */
export const showersIn = (tile: TileId, perMeter: number, bursts: readonly Cloudburst[]) =>
  bursts.flatMap(({ id, at, radiusM, rain, wet }): TileShower[] => {
    const { x, y } = lngLatToTile(tile, ...at);
    const reach = radiusM * perMeter;
    const outside = Math.max(-x, -y, x - EXTENT, y - EXTENT);
    return outside < reach + NEAR_M * perMeter ? [{ id, x, y, reach, rain, wet }] : [];
  });

/** How hard the hardest of them rains on a place, or how wet it is there: less towards a rim. */
export function showerOver(
  showers: readonly TileShower[],
  { x, y }: { x: number; y: number },
  what: keyof Falls = 'rain',
): number {
  let most = 0;
  for (const shower of showers) {
    const [east, south] = [(x - shower.x) / shower.reach, (y - shower.y) / shower.reach];
    const inside = Math.min(1, (1 - east * east - south * south) * RIM);
    most = Math.max(most, inside * shower[what]);
  }
  return most;
}

const DEGREE_M = 111_320;
/** What falls on a place, or lies there: the city's own, or more under a little cloud. */
export function fallsAt(
  [lng, lat]: readonly [number, number],
  bursts: readonly Cloudburst[],
  { rain, wet }: Falls,
): Falls {
  if (!bursts.length) return { rain, wet };
  const across = DEGREE_M * Math.cos((lat * Math.PI) / 180);
  const rounds = bursts.map(({ at, radiusM, ...falls }) => ({
    ...falls,
    x: (at[0] - lng) * across,
    y: (lat - at[1]) * DEGREE_M,
    reach: radiusM,
  }));
  const most = (what: keyof Falls) => showerOver(rounds, { x: 0, y: 0 }, what);
  return { rain: Math.max(rain, most('rain')), wet: Math.max(wet, most('wet')) };
}

const DRY = {
  u_showerCount: 0,
  u_showers: Array<number>(4 * MOST_BURSTS).fill(0),
  u_soaked: Array<number>(MOST_BURSTS).fill(0),
};
const LITTLE = { u_rain: 1e-6, u_wet: 1e-6 };
/**
 * What `showerGlsl` asks for. Where it rains nowhere else, or not yet everywhere (rain-front.ts),
 * `u_rain` and `u_wet` come with it as next to nothing: the shaders look for a cloud or an edge only
 * where they are more than 0.
 */
export function showerUniforms(
  frame: Pick<DrawingFrame, 'weather' | 'placement' | 'view' | 'grid' | 'metersPerPx'>,
) {
  const { weather, placement, view, grid, metersPerPx } = frame;
  const { bursts, front, rain, wet = 0 } = weather;
  const edge = frontUniforms(frame);
  if (!bursts?.length) return { ...DRY, ...edge, ...(front && LITTLE) };
  const [u_showers, u_soaked] = [[...DRY.u_showers], [...DRY.u_soaked]];
  bursts.forEach((burst, i) => {
    const [col, row] = placement.toCell(...burst.at);
    const [x, y] = [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY];
    u_showers.splice(i * 4, 4, x, y, burst.radiusM / metersPerPx, burst.rain);
    u_soaked[i] = burst.wet;
  });
  return {
    u_rain: front ? LITTLE.u_rain : Math.max(rain, LITTLE.u_rain),
    u_wet: front ? LITTLE.u_wet : Math.max(wet, LITTLE.u_wet),
    u_showerCount: bursts.length,
    u_showers,
    u_soaked,
    ...edge,
  };
}

export const showerGlsl = /* glsl */ `${frontGlsl}
uniform int u_showerCount;     // the little clouds' rounds: where and how far, canvas px, and how hard it rains
uniform vec4 u_showers[${MOST_BURSTS}];
uniform float u_soaked[${MOST_BURSTS}];    // how wet each has made the ground
float roundAt(vec2 at, int i) {
  vec2 away = (at - u_showers[i].xy) / u_showers[i].z;
  return clamp((1.0 - dot(away, away)) * ${RIM.toFixed(1)}, 0.0, 1.0);
}
float showerAt(vec2 at) {
  float rain = frontRain(at);
  for (int i = 0; i < u_showerCount; i++) rain = max(rain, u_showers[i].w * roundAt(at, i));
  return rain;
}
float soakedAt(vec2 at) {
  float wet = frontWet(at);
  for (int i = 0; i < u_showerCount; i++) wet = max(wet, u_soaked[i] * roundAt(at, i));
  return wet;
}
`;
