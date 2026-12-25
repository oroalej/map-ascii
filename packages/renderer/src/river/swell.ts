/**
 * The waves a boat leaves (SPEC.md §4 "Water"), as deep water makes them: a V that opens as fast as
 * its waves travel, whatever the boat does by then, so it goes on to the banks after the boat has
 * passed. Each arm is no line but a train of a few crests, one behind the other, that lie askew to it
 * like the barbs of a feather. They die down as they spread, and a bank sends a fainter train back.
 *
 * `swellAt` and `swellGlsl` are twins: what floats is rocked by the same waves that are drawn.
 */

import { float } from '../shaders/float';

/** Kelvin's wake: how far its front is aside for each m behind, and which way the crests travel there. */
const CUSP = 1 / Math.sqrt(8);
const ALONG = Math.sqrt(2 / 3),
  ASIDE = Math.sqrt(1 / 3);

export const SWELL = {
  cusp: CUSP,
  along: ALONG,
  aside: ASIDE,
  /** The slowest that makes waves, m/s, how high the lowest are, 0-1, and at what speed the highest. */
  slowest: 0.45,
  least: 0.4,
  full: 3,
  /** From crest to crest at the front, m for each (m/s)²: two thirds of 2π/g. */
  length: (2 / 3) * ((2 * Math.PI) / 9.81),
  /** How far before the front and behind it the train goes, in wavelengths. */
  before: 0.45,
  behind: 1.15,
  /** A train of waves gets longer on its way: twice as long, to the third power, after so many m. */
  spreads: 45,
  /** By how many m behind the boat they are down to 0.8 of their height, and after how long to a third, s. */
  thins: 18,
  calms: 34,
  /** How much of a wave a bank sends back: mud and grass take most of it. */
  back: 0.45,
  /** For how long it is drawn, s. */
  lasts: 75,
} as const;

/** A place in a boat's wake. */
export type Wash = {
  /** How far aside of where the boat went it is, m, and how far the bank is on that side. */
  aside: number;
  room: number;
  /** How long ago the boat was there, s, and how fast it went, m/s. */
  since: number;
  speed: number;
  /** From crest to crest, m. */
  length: number;
};

/** How high the waves of a boat are at its speed, 0-1. */
export const swellSize = (speed: number) =>
  speed < SWELL.slowest
    ? 0
    : SWELL.least + (1 - SWELL.least) * Math.min(1, speed / SWELL.full) ** 1.5;

/** How much of a train there is so far past its front, m, less than 0 behind it. */
function train(past: number, length: number, went: number): number {
  const long = past > 0 ? SWELL.before : SWELL.behind * Math.cbrt(1 + went / SWELL.spreads);
  const x = past / (long * length);
  return Math.exp(-x * x);
}

/**
 * The train on its way out, and the one the bank sends back: how high each is there, 0-1, and where
 * between two crests, in turns: a crest at each whole one.
 */
export type Trains = { out: number; outTurn: number; back: number; backTurn: number };
export function swellAt({ aside, room, since, speed, length }: Wash, into?: Trains): Trains {
  const trains = into ?? { out: 0, outTurn: 0, back: 0, backTurn: 0 };
  const went = speed * since,
    front = SWELL.cusp * went,
    returned = 2 * room - aside;
  const calm =
    Math.cbrt(SWELL.thins / (SWELL.thins + went)) * Math.exp(-((since / SWELL.calms) ** 2));
  trains.out = calm * train(aside - front, length, went);
  trains.outTurn = (aside * SWELL.aside - went * SWELL.along) / length;
  trains.back = calm * SWELL.back * train(returned - front, length, went);
  trains.backTurn = (returned * SWELL.aside - went * SWELL.along) / length;
  return trains;
}

/** `swellAt`: how high the train is that goes out and where in it, and the same of the one sent back. */
export const swellGlsl = /* glsl */ `
float trainAt(float past, float long_, float went) {
  float x = past / (long_ * (past > 0.0 ? ${float(SWELL.before)} : ${float(SWELL.behind)} * pow(1.0 + went / ${float(SWELL.spreads)}, 0.33333)));
  return exp(-x * x);
}
vec4 swellAt(float aside, float room, float since, float went, float long_) {
  float front = ${float(SWELL.cusp)} * went, returned = 2.0 * room - aside;
  float calm = pow(${float(SWELL.thins)} / (${float(SWELL.thins)} + went), 0.33333) * exp(-since * since / ${float(SWELL.calms ** 2)});
  return vec4(
    calm * trainAt(aside - front, long_, went), (aside * ${float(SWELL.aside)} - went * ${float(SWELL.along)}) / long_,
    calm * ${float(SWELL.back)} * trainAt(returned - front, long_, went), (returned * ${float(SWELL.aside)} - went * ${float(SWELL.along)}) / long_);
}
`;
