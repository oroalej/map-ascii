/**
 * Clouds that spill over a mountain's ridge (SPEC.md §4 "Clouds that pour over the ridge"). The wind
 * lifts air up one side, where it turns to cloud; on the other side it sinks, warms, and the cloud
 * dissolves on its way down. So where they pour is worked out from the land and the season's wind: from
 * each place, how high the land stands on the side that the wind comes from, and how far under that it is.
 */
import type { Relief } from '@atlas/shared';
import { ramp, SKY, skyNoise } from '../life/sky';
import { lerp, smoothstep } from '../math';
import { anyIn, blocksOf, placeOf, spanOf, type Blocks } from './ground';
import { landReader } from './horizon';
import { cells } from './streaks';
import type { LngLatBounds } from '../life/procession';

const RAD = Math.PI / 180;
const DEGREE = 111_320;

export const POUR = {
  /** How far up the wind the land is looked at for the ridge, m, and in what steps. */
  reach: 3600,
  look: 200,
  /** A ridge so much lower than where the clouds lie has none of it, and one so much higher all, m. */
  brim: 260,
  /** How far down a slope it comes at its most before the last of it is gone, m of height. */
  falls: 720,
  /**
   * It comes down in tongues: how wide they are, m, how fast they come and go, m of their noise a
   * second, and how much of that way the shortest and the longest of them come.
   */
  tongues: 520,
  drifts: 5,
  reaches: [0.12, 1.4],
  /** How much of its way is the wind's own, and the rest the slope's. */
  blown: 0.45,
  /** What the picture's bytes are in: m to a step. */
  step: 8,
  /** Another season's wind is another way: it stops, and comes from there. Degrees. */
  turns: 20,
  /** In a wind no stronger than the first there is none, and all of it from the second. */
  wind: [0.3, 0.7],
  /** With less than this there is none to see. */
  least: 0.04,
} as const;

/** Which of the sky's noises the tongues are. */
export const TONGUES = 41;

/** Four bytes a cell of the relief: how far it lies under the ridge, how high that is, and which way the air goes, east and south. */
export type PourField = {
  /** Where the wind comes from, degrees. */
  from: number;
  sill: number;
  data: Uint8Array;
  blocks: Blocks;
};

/** `sill` is from which height on ridges have it, m (the pack's `pours.over`). */
export function pourField(relief: Relief, from: number, sill: number): PourField {
  const { bounds, cols, rows } = relief;
  const [west, south, east, north] = bounds;
  const land = landReader(relief);
  const upwind = [Math.sin(from * RAD), Math.cos(from * RAD)] as const;
  const perMeter = [1 / (DEGREE * Math.cos((RAD * (south + north)) / 2)), 1 / DEGREE] as const;
  const data = new Uint8Array(cols * rows * 4);
  const byte = (value: number) => Math.round(Math.max(0, Math.min(255, value)));
  const [wide, high] = spanOf(relief);
  const [dx, dy] = [wide / cols, high / rows];
  for (let i = 0; i < cols * rows; i++) {
    const lng = west + (((i % cols) + 0.5) / cols) * (east - west),
      lat = north - ((Math.floor(i / cols) + 0.5) / rows) * (north - south);
    /** So many m east and south of there. */
    const at = (x: number, y: number) => land(lng + x * perMeter[0], lat - y * perMeter[1]) ?? 0;
    const own = at(0, 0);
    let ridge = own;
    for (let far: number = POUR.look; far <= POUR.reach; far += POUR.look)
      ridge = Math.max(ridge, at(upwind[0] * far, -upwind[1] * far));
    // Over a wide stretch, as such a mass of air goes by the slope and not by its every gully.
    const [x, y] = [at(-2 * dx, 0) - at(2 * dx, 0), at(0, -2 * dy) - at(0, 2 * dy)];
    const steep = Math.hypot(x / dx, y / dy) || 1;
    const way = [
      (1 - POUR.blown) * (x / dx / steep) - POUR.blown * upwind[0],
      (1 - POUR.blown) * (y / dy / steep) + POUR.blown * upwind[1],
    ] as const;
    const long = Math.hypot(...way) || 1;
    data[4 * i] = byte((ridge - own) / POUR.step);
    data[4 * i + 1] = byte(ridge / POUR.step);
    data[4 * i + 2] = byte(128 + (127 * way[0]) / long);
    data[4 * i + 3] = byte(128 + (127 * way[1]) / long);
  }
  return {
    from,
    sill,
    data,
    blocks: blocksOf(cols, rows, (i) => spillsAt(data, i, sill, POUR.reaches[1]) > 0),
  };
}

/** How much cloud comes to a cell: 1 at the ridge, none from where the last of it is gone. */
function spillsAt(data: Uint8Array, cell: number, sill: number, amount: number): number {
  const [under, ridge] = [data[4 * cell]! * POUR.step, data[4 * cell + 1]! * POUR.step];
  const over = smoothstep(-POUR.brim, POUR.brim, ridge - sill);
  return over * Math.max(0, 1 - under / (POUR.falls * Math.max(0.01, amount)));
}

/** How much of it there is by the wind: only where that blows. */
export const pourWind = (strength: number) => ramp(strength, ...POUR.wind);

/** Whether any of it may be in a view. */
export const pourIn = ({ bounds, cols, rows }: Relief, { blocks }: PourField, view: LngLatBounds) =>
  anyIn({ bounds, cols, rows }, blocks, view);

/** How far the tongues' noise has gone by the real clock, m: the sky's noise begins again after its wrap. */
export const tonguesAt = (clock: number) => (clock * POUR.drifts) % SKY.wrap;

/**
 * How thick it lies over a place, but for the streaks in it, 0–1: for a click, the legend and Sound. It
 * has the same tongues as the shader (pour-shader.ts).
 */
export function pourAt(
  relief: Relief,
  { data, sill }: PourField,
  amount: number,
  [lng, lat]: readonly [number, number],
  clock: number,
): number {
  if (amount < POUR.least) return 0;
  const [x, y] = placeOf(relief, lng, lat),
    [wide, high] = spanOf(relief);
  if (x < 0 || y < 0 || x >= wide || y >= high) return 0;
  const { cols, rows } = relief;
  const cell = Math.floor((y / high) * rows) * cols + Math.floor((x / wide) * cols);
  const tongue = skyNoise([x, y + tonguesAt(clock)], cells(POUR.tongues), TONGUES);
  return spillsAt(data, cell, sill, amount * lerp(...POUR.reaches, smoothstep(0.25, 0.75, tongue)));
}
