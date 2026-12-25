/**
 * How the empty lots (raster/empty-lots.ts) stand on a day (SPEC.md §4): what grows there comes up
 * with the rains (life/year.ts `overgrown`), until somebody cuts it. Each lot has a round of its own
 * for that, told from its dice and the day alone, as the asphalt has (pavement.ts); and one that a man
 * has cut before the visitor's eyes (wildlife/lot-cutters.ts) stays so. Illustrative: nobody has
 * written down when any lot is cut.
 */
import { clamp } from '../math';
import { float } from '../shaders/float';
import { ROAD_STRIDE } from '../raster/road-records';

export const LOT = {
  /** How many days go by from one cut to the next, at least, and up to so many more. */
  every: [75, 90],
  /** How long it takes until it is as high as it was, days. */
  grows: 45,
  /** And how long what was cut lies about. */
  lies: 6,
  /** How high it stands when next to nothing grows, of when all does. */
  least: 0.36,
  /** How wide a lane is that a man cuts, m. */
  lane: 1.8,
} as const;
/** The lots that were cut before the visitor's eyes, as many as their shader has room for. */
export const MOST_CUTS = 4;
/** A lot that is being cut, or was: its dice, on which day, and how much of it is done, 0–1. */
export type LotCut = { seed: number; day: number; done: number };
/** What the lots go by, besides the year: the day (`epochDay`), and who has been at them. */
export type LotsNow = { day: number; cuts: readonly LotCut[] };

/** How many days ago a lot with these dice, 0–65535, was last cut. */
export function sinceCut(seed: number, day: number): number {
  const every = LOT.every[0] + (seed % LOT.every[1]);
  return (((day + (seed >> 6)) % every) + every) % every;
}
/** How high all of it stands, 0–1, so many days after a cut. */
export function lotHeight(days: number, overgrown: number): number {
  const t = clamp(days / LOT.grows);
  return (LOT.least + (1 - LOT.least) * overgrown) * t * (2 - t);
}
/** Its twins. */
export const lotGlsl = /* glsl */ `
int sinceCut(int seed, int day) {
  int every = ${LOT.every[0]} + seed % ${LOT.every[1]};
  return (day + (seed >> 6)) % every;
}
float lotHeight(int days, float overgrown) {
  float t = min(float(days) / ${float(LOT.grows)}, 1.0);
  return mix(${float(LOT.least)}, 1.0, overgrown) * t * (2.0 - t);
}
// Whether the man has been by here: he goes up and down it, from one side to the other. x is m from
// its front, y from its middle.
bool mown(float x, float y, float deep, float half_, float done) {
  float lanes = max(floor(2.0 * half_ / ${float(LOT.lane)} + 0.5), 1.0), at = clamp((y + half_) / (2.0 * half_), 0.0, 0.999) * lanes;
  float lane = floor(at), along = clamp(x / deep, 0.0, 1.0);
  return (lane + (mod(lane, 2.0) > 0.5 ? 1.0 - along : along)) / lanes < done;
}
`;

/** Where he is by then: m from the front, and from the middle; and which way he goes, 1 or -1 up it. */
export function mowsAt(done: number, deep: number, half: number) {
  const lanes = Math.max(Math.floor((2 * half) / LOT.lane + 0.5), 1);
  const at = Math.min(done, 0.9999) * lanes,
    lane = Math.floor(at),
    way = lane % 2 ? -1 : 1;
  const along = at - lane;
  return {
    x: deep * (way > 0 ? along : 1 - along),
    y: ((lane + 0.5) / lanes) * 2 * half - half,
    way,
  };
}
/** How far he walks for all of it, m. */
export const mowsFor = (deep: number, half: number) =>
  Math.max(Math.floor((2 * half) / LOT.lane + 0.5), 1) * deep;

/** A lot as its record has it (raster/empty-lots.ts): the middles of its front and back in tile units. */
export type Lot = {
  front: readonly [number, number];
  back: readonly [number, number];
  half: number;
  kind: number;
  fence: number;
  seed: number;
  deep: number;
};
export const lotsOf = (records: Float32Array | undefined): Lot[] =>
  Array.from({ length: (records?.length ?? 0) / ROAD_STRIDE }, (_, i) => {
    const [ax, ay, bx, by, half, kind, fence, seed, deep] = records!.subarray(i * ROAD_STRIDE);
    return { front: [ax!, ay!], back: [bx!, by!], half: half!, kind: kind!, fence: fence!, seed: seed!, deep: deep! }; // prettier-ignore
  });
