/**
 * Which lights of the streets burn just now, how brightly and in what color (river/glints.ts): by the
 * same moments, clocks and seeds as they themselves are drawn with, so that a light and its reflection
 * go on, flicker and change together.
 */
import { ramp } from '../characters';
import { cellHash } from '../glyphs/select';
import type { StreetFixture } from '../life/fixtures';
import { DUSK } from '../life/lamp-day';
import { LAMP_TINTS, LampState } from '../life/lights';
import { festivePulse } from '../life/seasonal-installations';
import { pedestrianState, signalLight, signalState, type SignalOffsets } from '../life/signals';

export type Rgb = readonly [number, number, number];
export type LightFixture = Extract<
  StreetFixture,
  {
    kind: 'streetlight' | 'signal' | 'pedestrian-signal' | 'season-lantern' | 'season-installation';
  }
>;
/** What the lights go by: how bright the day is for lamps, 0-1 (life/lamp-day.ts), seconds, and the signals' clock. */
export type LightNow = {
  lampDay: number;
  time: number;
  clock: { at: number; offsets?: SignalOffsets | undefined };
};

/** How far it is on the way from one to the other, 0-1, slowly at both ends: `smoothstep`. */
export const gently = (at: number, range: readonly [number, number]) => {
  const way = ramp(at, range);
  return way * way * (3 - 2 * way);
};

const rgb = (hex: number): Rgb => [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
/** A streetlight, as it lights the ground (`LAMP` in shaders/glyph.ts). */
const LAMP: Rgb = [1, 0.78, 0.45];
const TINTS = LAMP_TINTS as unknown as readonly Rgb[];
/** What shines by itself in the streets (`INKS` in drawings/furniture.ts). */
const RED = rgb(0xff4030),
  AMBER = rgb(0xffb520),
  GREEN = rgb(0x40f080),
  BLUE = rgb(0x6fa0ff),
  PALE = rgb(0xffd88a);
const SIGNALS = { red: RED, amber: AMBER, green: GREEN } as const;
/** The looks a star goes through, and the star on top of a tree (`LOOKS` in drawings/furniture.ts). */
const STARS = [RED, PALE, GREEN] as const;
const TREES = [PALE, BLUE, AMBER, RED] as const;
/** The bulbs of a string: of the season's own colors one after another, or all of them warm. */
const STRINGS = [0xf05b5b, 0xffd26f, 0x7ccf9d].map(rgb);
const WARM: Rgb = [1, 0.82, 0.5];
/** Most of the bulbs in a tree's crown are gold (`tint` in shaders/glyph.ts). */
const GOLD: Rgb = [1, 0.77, 0.32];
/** What most of the bulbs along each ride's edge are (life/carnival.ts). */
const RIDES = {
  midway: GOLD,
  carousel: GOLD,
  'ferris-wheel': rgb(0x42f26b),
  'bumper-cars': rgb(0xff47a1),
  booth: rgb(0xff382b),
} as const;

/** How strong each is beside a streetlight, 0-1. */
export const STRONG = {
  streetlight: 1,
  signal: 0.7,
  'pedestrian-signal': 0.4,
  'season-lantern': 0.55,
  'christmas-tree': 0.7,
  'decorated-canopy': 0.55,
  'light-string': 0.45,
  carnival: 0.85,
} as const;

/** Whether something in the street is a light that can burn: not broken, and not without power. */
export function isLight(fixture: StreetFixture): fixture is LightFixture {
  switch (fixture.kind) {
    case 'streetlight':
      return !fixture.out && fixture.state !== LampState.dead;
    case 'signal':
    case 'pedestrian-signal':
      return true;
    case 'season-lantern':
      return !fixture.out;
    case 'season-installation': {
      const { record, out } = fixture;
      // The grounds of a carnival are no light, but what stands on them is (`installationLamps`).
      return (
        !out &&
        record.kind !== 'access-path' &&
        (record.kind !== 'carnival' || record.style !== 'midway')
      );
    }
    default:
      return false;
  }
}

export const strengthOf = (light: LightFixture): number =>
  light.kind !== 'season-installation'
    ? STRONG[light.kind]
    : light.record.kind === 'access-path'
      ? 0
      : STRONG[light.record.kind];

/** How far the lights show against the sky, 0-1: `u_lamps` (drawings/streets.ts), at any zoom. */
export const nightfall = (lampDay: number) => ramp(1.5 - 2 * lampDay, [0, 1]);

/** Whether the streetlights are on: `switchedOn` in shaders/glyph.ts. Those that aren't yet are `out`. */
const switchedOn = (lampDay: number) => gently(1 - lampDay, [DUSK - 0.04, DUSK]);
/** A faulty lamp, humming and then off and on: `lampStutter` in shaders/glyph.ts. */
function stutter(time: number, seed: number): number {
  const spell = cellHash(Math.floor(time * 0.8 + seed * 0.37), seed + 101);
  if (spell & 3) return 0.9 + 0.1 * Math.sin(time * 23 + seed);
  return (cellHash(Math.floor(time * 13), seed + 202) & 255) < 120 ? 0.06 : 1;
}

/** How brightly it burns, 0-1, but for how dark it is around it. */
export function burning(light: LightFixture, { lampDay, time }: LightNow): number {
  if (light.kind === 'streetlight') {
    // One that comes on is dim at first (power/wave.ts).
    const on = switchedOn(lampDay) * (light.glow ?? 1);
    // With reduced motion it holds still.
    return light.state === LampState.flicker && time ? on * stutter(time, light.seed) : on;
  }
  return light.kind === 'season-installation' ? festivePulse(time, light.record.seed, !time) : 1;
}

/** Its color now, or undefined while it is dark. */
export function colorOf(light: LightFixture, { time, clock }: LightNow): Rgb | undefined {
  switch (light.kind) {
    case 'streetlight':
      return light.tint ? TINTS[light.tint - 1] : LAMP;
    case 'signal': {
      const { seed, group, midBlock } = light;
      const shows = signalLight(signalState(seed, clock.at, midBlock, clock.offsets), group);
      return shows === 'dark' ? undefined : SIGNALS[shows];
    }
    case 'pedestrian-signal': {
      const { seed, group, midBlock } = light;
      const state = pedestrianState(seed, clock.at, midBlock, group, clock.offsets);
      // The walking figure blinks while the crossing clears (drawings/streets.ts `signaling`).
      if (state === 'dark' || (state === 'flash' && Math.floor(clock.at * 2) % 2)) return undefined;
      return state === 'dont' ? RED : GREEN;
    }
    case 'season-lantern':
      return STARS[Math.floor(time * 0.7 + 0.3 * (light.lamp.seed & 31)) % STARS.length];
    case 'season-installation':
      return festive(light.record, time);
  }
}

function festive(
  record: Extract<LightFixture, { kind: 'season-installation' }>['record'],
  time: number,
): Rgb | undefined {
  switch (record.kind) {
    case 'christmas-tree': {
      // Its star takes every third step of the lights that run through it (`Moves.runs`).
      const step = Math.floor(time * 1.6 + 0.3 * (record.seed & 31));
      return TREES[Math.floor(step / 3) % TREES.length];
    }
    case 'light-string':
      // From one color to the next every two seconds, as each of its bulbs does.
      return record.palette === 'christmas'
        ? STRINGS[(Math.floor(time / 2) + (record.seed & 31)) % STRINGS.length]
        : WARM;
    case 'decorated-canopy':
      return GOLD;
    case 'carnival':
      return RIDES[record.style];
    case 'access-path':
      return undefined;
  }
}
