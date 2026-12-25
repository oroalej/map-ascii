/**
 * How sound travels through the city (SPEC.md §4 "Sound"): what far bells and horns are like when
 * they get here, what is left of the street from higher up, and what the place around the visitor
 * does to a sharp sound. Fog and walls on the way are part of how near anything is (view.ts
 * `closeness`), so whatever goes by that has them already.
 */
import type { Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { ROOFS, TREES } from './cover';
import type { Level } from './mix';
import type { ShotName, SoundName } from './synth';
import { clamp, hearFrom, offset, ramp, share, thicken } from './view';

/** Meters a second. */
const SPEED = 343;
/** A sound that crosses the city is half as loud at this share of its reach, and falls off so fast. */
const HALF_WAY = 0.125;
const FALLS_OFF = 1.5;

/** Something heard across the city: how loud and near, 0-1, from which side, and how many s late. */
export type Arrival = { loud: number; near: number; pan: number; late: number };

/**
 * What is loud enough to cross the city is heard whether or not it is on the screen: the farther,
 * the later, softer and duller.
 */
export function across(
  s: Parameters<typeof hearFrom>[0],
  at: { lng: number; lat: number },
  name: ShotName,
): Arrival {
  const { meters } = hearFrom(s, at, true);
  const far = thicken(meters, s.fog) / carryOf(name);
  const [x, y] = offset(s.bounds, at.lng, at.lat);
  return {
    loud: ramp(1, 0.75, far) / (1 + (far / HALF_WAY) ** FALLS_OFF),
    near: clamp(1 - far),
    // From off the screen it is the way it lies that counts.
    pan: x / Math.max(1, Math.abs(x), Math.abs(y)),
    late: meters / SPEED,
  };
}

/**
 * Zooming out, the street (`low`, 0-1) runs together into the hum of the city, which sinks away
 * under the wind by the widest view (`high`).
 */
const HUMS = { street: [16.2, 18.7], wind: [16.2, 15] } as const;
export const heights = (zoom: number) => ({
  low: ramp(...HUMS.street, zoom),
  high: ramp(...HUMS.wind, zoom),
});

/**
 * How much of the streets' noise there is right here, 0-1: all of it on a main road, and this much in
 * an alley, for this share of a main road within a few steps.
 */
const ALLEY = 0.3;
const MAIN_ROAD = 0.12;
export function roadside({ below }: Pick<Surroundings, 'below'>) {
  const main = (below.road_major?.share ?? 0) + (below.road_mid?.share ?? 0);
  return ALLEY + (1 - ALLEY) * ramp(0, MAIN_ROAD, main);
}

/** What the place does to a sharp sound: how much `echo` tall buildings throw back, how `open` the land is. */
export type Setting = { echo: number; open: number };
export const NOWHERE: Setting = { echo: 0, open: 0 };
/** So much of the ground under roofs, or under trees, and it is no open land any more. */
const CLOSED = { roofs: [0.02, 0.12], trees: [0.25, 0.6] } as const;
export function settingOf(s: Surroundings): Setting {
  return {
    echo: s.tall(),
    open:
      (1 - ramp(...CLOSED.roofs, share(s, ROOFS))) * (1 - ramp(...CLOSED.trees, share(s, TREES))),
  };
}

/** Loud, sharp sounds that walls throw back, and how much of each, 0-1. */
const ECHOES: Partial<Record<SoundName, number>> = {
  jeepHorn: 0.8,
  tricycleHorn: 0.8,
  carHorn: 0.8,
  truckHorn: 0.8,
  fireHorn: 0.8,
  trainHorn: 0.7,
  thunder: 1,
  thunderclap: 1,
  farThunder: 0.7,
  thunderTail: 0.7,
  burst: 0.8,
  bang: 0.8,
  bump: 0.5,
  bark: 0.4,
  howl: 0.4,
  carAlarm: 0.5,
  bell: 0.35,
};
/** Over open fields they come from farther off, and softer. */
const FIELD = { near: 0.3, gain: 0.25 } as const;

/** A sound as it is heard in a place like this, and how much of it echoes. */
export function placed(
  name: SoundName,
  level: Level,
  { echo, open }: Setting,
): Level & { echo: number } {
  const sharp = ECHOES[name] ?? 0;
  if (!sharp || !open) return { ...level, echo: sharp * echo };
  const { gain, near = 1 } = level;
  return {
    ...level,
    gain: gain * (1 - FIELD.gain * open),
    near: near * (1 - FIELD.near * open),
    echo: sharp * echo * (1 - open),
  };
}
