/**
 * How wet the ground is where no water stands (SPEC.md §4), as rain leaves the streets wet
 * (rain.ts): dark where a film of water lies on them, and dry again first in the tracks of the tires,
 * then on the rest of the lanes, and last round the puddles (puddles.ts), which lie in the same
 * hollows. The rain itself wets all of it alike, drop by drop.
 */
import { float } from '../shaders/float';
import { LANE_WIDTH_M, NARROWER } from '../road-lanes';
import { MIDDLE_GAP_M, ROAD_AVOID, ROAD_MARGIN_M } from './config';
import { hollowAt } from './puddles';
import { ramp, type Meters } from './sky';

export const DAMP = {
  /** How far from the middle of a lane a vehicle's tires run, m, and half as wide as what they dry. */
  tire: 0.75,
  half: 0.35,
  /** The same of what the rest of the traffic dries: a lane without its edges. */
  lane: 1.5,
  /** How much sooner each of them dries than the ground beside it, of how wet the streets are. */
  sooner: { tire: 0.45, lane: 0.12 },
  /** From so wet on the film covers all but the tracks, and how deep a hollow keeps it then and last. */
  whole: 0.62,
  hollows: [0.2, 0.88],
  /** How much of the hollows' depth there is between dry ground and a whole film. */
  rim: 0.14,
  /** Rain has wet every spot of the ground when the streets are half as wet as they get. */
  drops: 2,
  /** How far beside a vehicle it still counts: the strips' lanes are measured up to here, m. */
  reach: 2,
} as const;
/** Half of a car, which keeps so far from the middle of a street and from its kerb, m (config.ts `laneOffset`). */
const CAR = 0.9;
const ROOM = {
  middle: CAR + MIDDLE_GAP_M,
  verge: +(CAR - ROAD_AVOID.shoulder).toFixed(3),
  kerb: CAR + ROAD_MARGIN_M,
} as const;

/**
 * How far `aside` (m, from the middle of the street) is from the middle of the nearest lane: the
 * same lanes the traffic keeps to (config.ts `laneOffset`). `painted` is how many the paint divides
 * all of the street into; without any it is one that goes both ways, as most of them are.
 */
export function laneAway(aside: number, half: number, painted = 0): number {
  const y = Math.abs(aside);
  if (painted > 0) {
    const wide = (2 * half) / painted,
      at = (y + half) / wide;
    return Math.abs(at - Math.floor(at) - 0.5) * wide;
  }
  const count = Math.max(1, Math.floor(half / LANE_WIDTH_M + NARROWER)),
    wide = half / count;
  const middle = (Math.min(count - 1, Math.floor(y / wide)) + 0.5) * wide;
  const own = Math.min(ROOM.middle, half - ROOM.verge);
  return Math.abs(y - Math.max(0, own, Math.min(middle, half - ROOM.kerb)));
}

/**
 * How much of a film lies here, 0–1, on streets this `wet`: `lane` m from the middle of a lane
 * (`DAMP.reach` where there is none), seen in characters `size` m wide. While it `rains`, 0–1, each
 * spot gets wet at a time of its own (`dice`).
 */
export function dampAt(
  at: Meters,
  lane: number,
  wet: number,
  size: number,
  rains = 0,
  dice = 0,
): number {
  if (dice < DAMP.drops * wet * Math.min(1, 10 * rains)) return 1;
  const { tire, half, sooner, whole, hollows, rim } = DAMP;
  const track = 1 - ramp(Math.abs(lane - tire) - half - 0.25 * size, -0.1, 0.1);
  const left =
    wet - Math.max(track * sooner.tire, (1 - ramp(lane, DAMP.lane - 0.2, DAMP.lane)) * sooner.lane);
  if (left <= 0) return 0;
  const least = hollows[1] + (hollows[0] - hollows[1]) * Math.min(1, left / whole);
  return ramp(hollowAt(at), least - rim / 2, least + rim / 2);
}

/** Needs nothing before it: the streets' strips (shaders/roads.ts) measure the lanes. */
export const laneGlsl = /* glsl */ `
float laneAway(float aside, float wide, float painted) {
  float y = abs(aside);
  if (painted > 0.0) return abs(fract((y + wide) / (2.0 * wide) * painted) - 0.5) * 2.0 * wide / painted;
  float count = max(1.0, floor(wide / ${float(LANE_WIDTH_M)} + ${float(NARROWER)})), each = wide / count;
  float lane = min((min(count - 1.0, floor(y / each)) + 0.5) * each, wide - ${float(ROOM.kerb)});
  return abs(y - max(0.0, max(min(${float(ROOM.middle)}, wide - ${float(ROOM.verge)}), lane)));
}
`;
/** With `hollowAt` (puddles.ts) for how deep a hollow it is in. */
export const dampGlsl = /* glsl */ `
// How much of a film of water lies here, 0-1 (life/damp.ts).
float dampIn(float hollow, float lane, float wet, float size, float rains, float dice) {
  if (dice < ${float(DAMP.drops)} * wet * min(1.0, 10.0 * rains)) return 1.0;
  float track = 1.0 - clamp((abs(lane - ${float(DAMP.tire)}) - ${float(DAMP.half)} - 0.25 * size + 0.1) * 5.0, 0.0, 1.0);
  float left = wet - max(track * ${float(DAMP.sooner.tire)}, clamp((${float(DAMP.lane)} - lane) * 5.0, 0.0, 1.0) * ${float(DAMP.sooner.lane)});
  if (left <= 0.0) return 0.0;
  float least = mix(${float(DAMP.hollows[1])}, ${float(DAMP.hollows[0])}, min(1.0, left / ${float(DAMP.whole)}));
  return clamp((hollow - least) * ${float(+(1 / DAMP.rim).toFixed(3))} + 0.5, 0.0, 1.0);
}
`;
