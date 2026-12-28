/**
 * Lightning in a storm (SPEC.md §4): when it strikes, how far away, and how bright the map's
 * characters are in its light. The real clock and the city's own sky (`skyAnchor`) decide, as they
 * do for its showers (showers.ts), so every browser has the same strike at the same moment.
 *
 * Flashing light harms some people, and many of them never ask for reduced motion. So a strike is
 * one rise of light or two, and never three in a second (WCAG 2.3.1); the next one comes
 * `slot − within` seconds later at the earliest.
 */
import { utilitySeed } from '@atlas/shared';
import { hashed, ramp } from './sky';

export const LIGHTNING = {
  /** Time is cut into slots this long, seconds, and so many of them have a strike, */
  slot: 24,
  chance: 0.75,
  /** within this long of their start: about two a minute. */
  within: 12,
  /**
   * How far away the nearest and the farthest strike, meters, from whatever the visitor looks at. The
   * thunder of the farthest comes before the next strike, so only one is ever on its way.
   */
  nearest: 60,
  farthest: 4000,
  /** More of them are close than far: 1 would spread them evenly. One in six is under 300 m off. */
  spread: 1.5,
  /** The speed of its thunder, meters a second. */
  sound: 343,
  /** One whose thunder comes within this long, seconds, is right here: people jump at it. */
  here: 0.75,
  /** The simulation is told of a thunder for so long, seconds: it may skip a step (`rollingIn`). */
  told: 2,
  /**
   * The light is up in `rise` seconds, stays for `hold`, and dies away by e every `decay`. It stays
   * longer than a frame of the idle map, so that every strike is seen at its brightest.
   */
  rise: 0.04,
  hold: 0.05,
  decay: 0.13,
  /** So many of them flicker: light up once more, weaker, `at` seconds after the first time. */
  twice: 0.5,
  flicker: { at: 0.38, light: 0.45, decay: 0.18 },
  /** It is dark again after so long, seconds. */
  over: 1.2,
  /** Nothing else may flash until so long after it struck, s: a second after it has lit up for the second time. */
  calm: 1.45,
  /** How bright the farthest is; the nearest is 1. */
  dimmest: 0.7,
  /** How much of its light the day takes away. */
  day: 0.25,
  /**
   * It turns a character to this color, which one that is dark itself keeps `ink` of: a roof still
   * differs from a road. Any less blue, and a warm roof only turns gray. What is wet is brighter yet
   * (drawings/sheen.ts).
   */
  color: [0.74, 0.88, 1],
  ink: 0.48,
  /** Zoomed out, the map is not under the storm: none of it at `none`, all of it from `full` on. */
  zoom: { none: 12, full: 14 },
} as const;

const DRAWS = {
  comes: utilitySeed('lightning:comes'),
  start: utilitySeed('lightning:start'),
  far: utilitySeed('lightning:far'),
  side: utilitySeed('lightning:side'),
  twice: utilitySeed('lightning:twice'),
} as const;

export type Strike = {
  /** Its slot: no other strike has the same. */
  id: number;
  /** Seconds since it struck. */
  since: number;
  /** How far away, from the nearest (0) to the farthest (1), and on which side: −1 (left) to 1. */
  far: number;
  side: number;
  /** Seconds from its light to its thunder. */
  thunder: number;
  twice: boolean;
  /** Where in view it came down, if it is seen to (storm/bolt.ts). */
  at?: readonly [lng: number, lat: number];
};

/**
 * Whether the light of a strike shows: not of one that came down while lamps come on again. One of a
 * visitor's has waited for them itself (atlas/strikes.ts), and is timed by a clock that runs a little ahead
 * of a frame's `now`.
 */
export const isSeen = ({ at, since }: Pick<Strike, 'at' | 'since'>, now: number, calm: number) =>
  !!at || now - 1000 * since >= calm;

/** The last strike before `ms` (epoch), unless it is long gone. Called every frame. */
export function strikeAt(ms: number, seed: number): Strike | undefined {
  const { slot, chance, within, nearest, farthest, spread, sound, twice } = LIGHTNING;
  const seconds = ms / 1000;
  const current = Math.floor(seconds / slot);
  for (const id of [current, current - 1]) {
    const draw = (what: keyof typeof DRAWS) => hashed(id, DRAWS[what] ^ seed);
    const since = seconds - id * slot - within * draw('start');
    if (since < 0 || draw('comes') >= chance) continue;
    const far = draw('far') ** spread;
    return {
      id,
      since,
      far,
      side: 2 * draw('side') - 1,
      thunder: (nearest + (farthest - nearest) * far) / sound,
      twice: draw('twice') < twice,
    };
  }
  return undefined;
}

/** What there is to hear of one that came down so many m away. */
export function heardFrom(meters: number): Pick<Strike, 'far' | 'thunder'> {
  const { nearest, farthest, sound } = LIGHTNING;
  const away = Math.min(farthest, Math.max(nearest, meters));
  return { far: (away - nearest) / (farthest - nearest), thunder: away / sound };
}

/** The strike (`id`) whose thunder has just come, if one's has. */
export const rollingIn = (strike: Strike | undefined): number | undefined =>
  strike && strike.since >= strike.thunder && strike.since < strike.thunder + LIGHTNING.told
    ? strike.id
    : undefined;

/** Whether it struck right here. */
export const isHere = (strike: Strike | undefined) => !!strike && strike.thunder < LIGHTNING.here;

/** How bright a light is so long after it went on, 0-1, that dies away by e every `fall`. */
export const pulseAt = (at: number, fall: number) =>
  at < LIGHTNING.rise
    ? Math.max(0, at / LIGHTNING.rise)
    : Math.min(1, Math.exp((LIGHTNING.rise + LIGHTNING.hold - at) / fall));

/** How bright the characters are in a strike's light now, 0–1. */
export function glowOf({ since, far, twice }: Strike, daylight: number, zoom: number): number {
  const { decay, flicker, over, dimmest, day, zoom: seen } = LIGHTNING;
  if (since >= over) return 0;
  const light = Math.max(
    pulseAt(since, decay),
    twice ? flicker.light * pulseAt(since - flicker.at, flicker.decay) : 0,
  );
  const strength = 1 - (1 - dimmest) * far;
  return light * strength * (1 - day * daylight) * ramp(zoom, seen.none, seen.full);
}
