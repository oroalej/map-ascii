/**
 * The sparks of a line that a storm brought down (storm/cuts.ts), seen from above: they fly out from
 * its pole to all sides. In single characters, like whatever answers a click (touch/touches.ts).
 */
import { sample } from '../life/exhaust';
import { easeOut } from '../touch/ink';
import type { Pen, Touch } from '../touch/touches';

type LngLat = readonly [number, number];
type Burst = {
  sparks: number;
  /** How long it takes, s, and how far they fly: m, but so many characters at least. */
  seconds: number;
  reach: number;
  least: number;
  /** When its light goes on and off, s. */
  lit: readonly number[];
};

/** The moment it comes down, with the light of it on the ground (`FLARE` in power.ts); and now and then after. */
const BANG: Burst = { sparks: 18, seconds: 1.3, reach: 6, least: 4.5, lit: [0, 0.12, 0.21, 0.56] };
const SPIT: Burst = { sparks: 5, seconds: 0.55, reach: 2.4, least: 2, lit: [0, 0.09] };
/** From white hot to a dull red, and what draws each. */
const HEAT = [
  ['*', 0xffffff],
  ['+', 0xfff0a0],
  ["'", 0xffc24a],
  ['.', 0xd8702a],
] as const;
/** The light itself, a character at a time from its middle. */
const RAYS = [
  ['-', -2, 0],
  ['-', -1, 0],
  ['-', 1, 0],
  ['-', 2, 0],
  ['|', 0, -1],
  ['|', 0, 1],
  ['\\', -1, -1],
  ['/', 1, -1],
  ['/', -1, 1],
  ['\\', 1, 1],
] as const;

const burst =
  ({ sparks, seconds, reach, least, lit }: Burst, seed: number) =>
  ({ age, wide, tall, mark }: Pen) => {
    const far = Math.max(reach, least * wide);
    for (let i = 0; i < sparks; i++) {
      // Each its own way and as far as it has the force for; some go out sooner.
      const way = ((i + sample(seed, i, 1)) / sparks) * 2 * Math.PI;
      const flown = age / (seconds * (0.55 + 0.45 * sample(seed, i, 2)));
      if (flown >= 1) continue;
      const off = far * (0.35 + 0.65 * sample(seed, i, 3)) * easeOut(flown);
      const [glyph, color] = HEAT[Math.floor(flown * HEAT.length)]!;
      mark(glyph, (Math.cos(way) * off) / wide, (Math.sin(way) * off) / tall, color, true);
    }
    if (lit.filter((at) => age >= at).length % 2 === 0) return;
    if (sparks > SPIT.sparks)
      for (const [glyph, across, down] of RAYS) mark(glyph, across, down, HEAT[1][1], true);
    mark('*', 0, 0, HEAT[0][1], true);
  };
const touchOf = (kind: Burst, at: LngLat, seed: number): Touch => ({
  at,
  seconds: kind.seconds,
  layer: 'over',
  key: 'line',
  draw: burst(kind, seed),
});

/** The line comes down. */
export const bang = (at: LngLat, seed: number) => touchOf(BANG, at, seed);
/** It lies there, and spits. */
export const spit = (at: LngLat, seed: number) => touchOf(SPIT, at, seed);
