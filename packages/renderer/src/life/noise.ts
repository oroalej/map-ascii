/**
 * A bang that everybody hears (SPEC.md §4 "Noise"): thunder, a firework or a loud horn, as the map tells
 * it to whoever is startled by it: the birds in the trees (wildlife/startled.ts), and in the simulation
 * the birds that sit about, the dogs and the parked cars (life/world/noise.ts). It goes over the ground
 * as a wave, so those near to it hear it first.
 */
export type Noise = {
  kind: 'thunder' | 'burst' | 'horn';
  /** Where it comes from; that may be far outside the view. */
  lng: number;
  lat: number;
  /** How far off it still frightens anybody, m, and how loud it is there where it starts, 0-1. */
  reach: number;
  loud: number;
  /** How far it has come by now, m: thunder is told of as it gets to the view. */
  passed: number;
};

/**
 * How fast fright spreads, m/s: slower than sound, as each one takes its cue from the last one too, and
 * so that it can be seen to go from tree to tree.
 */
const WAVE = 62;

/** How many seconds from now it is heard so many m from where it was made. */
export const heardIn = ({ passed }: Pick<Noise, 'passed'>, meters: number): number =>
  Math.max(0, meters - passed) / WAVE;

/** How hard it hits somebody so far off, 0-1. */
export const loudAt = ({ reach, loud }: Pick<Noise, 'reach' | 'loud'>, meters: number): number =>
  meters >= reach ? 0 : loud * Math.sqrt(1 - meters / reach);
