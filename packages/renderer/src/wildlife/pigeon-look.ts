/** How the pigeons at a plaza are drawn, and those with them, and their grains (wildlife/pigeons.ts). */
import { BirdPose } from '../life/birds';
import { sample } from '../life/exhaust';
import { walkFlap } from '../life/people';
import type { VisibleAgent } from '../life/simulate';
import { easeOut, faded } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { headOf } from './flock';
import type { Now, Pigeon } from './flock-birds';
import { flees, flutters } from './flock-flight';
import { PACE, type Party, type Person } from './pigeon-party';

const GRAIN = [0xf6e7b4, 0xe9d08c, 0xfff4d2] as const;
export const LABELS = {
  feeder: 'Feeding the pigeons (simulated)',
  child: 'Child chasing pigeons (simulated)',
} as const;

export function personLook(
  { from }: Party,
  one: Person,
  clock: number,
  fieldLabel: string,
): VisibleAgent {
  const { x, y, way, look, walked, pace, hands, drawSeed } = one;
  const [lng, lat] = from([x, y]);
  const runs = pace > 2;
  const flap = pace > 0.05 ? walkFlap(walked, runs ? PACE.stride : PACE.step) : 0;
  // A grown-up's arm swings out as if to wave down a ride, and a child's two go up.
  const pose = clock < hands ? (look.figure === 'child' ? 'gesture' : 'hail') : undefined;
  return {
    kind: 'person',
    lng,
    lat,
    ahead: from([x + Math.cos(way), y + Math.sin(way)]),
    side: from([x + Math.sin(way), y - Math.cos(way)]),
    flap,
    people: [{ ...look, lateral: 0, back: 0, flap, ...(pose && { pose }) }],
    stays: true,
    drawSeed,
    fieldLabel,
  };
}
export function birdLook({ from }: Party, bird: Pigeon, now: Now): VisibleAgent {
  const { mode, x, y, way, seed, drawSeed } = bird;
  const { clock } = now;
  const [lng, lat] = from([x, y]);
  const flies = mode !== 'ground';
  const flap = flies ? Math.floor(clock * 6 + 2 * sample(seed, 0, 259)) & 1 : 0;
  return {
    kind: 'bird',
    lng,
    lat,
    ahead: from([x + Math.cos(way), y + Math.sin(way)]),
    flap,
    bird: {
      species: 'pigeon',
      pose: flies ? (flap ? BirdPose.raised : BirdPose.spread) : BirdPose.perched,
      ...(flies
        ? {
            ...(flees(bird, clock) && { flees: true }),
            ...(flutters(bird, clock) && { flutters: true }),
          }
        : { afoot: true }),
      head: headOf(bird, now),
    },
    drawSeed,
  };
}

/** What was thrown: in the air as it leaves the hand, and then on the ground until somebody has it. */
export function grainsOf({ plaza, at, flock }: Party, clock: number): LiveTouch {
  const { grains } = flock;
  return {
    ...{ id: plaza.seed, at, seconds: Infinity, age: 0, layer: 'ground', under: true },
    draw({ mark, wide, tall, night }: Pen) {
      for (const { x, y, from, thrown, lands } of grains) {
        const share = easeOut((clock - thrown) / (lands - thrown), 1.6);
        const which = Math.floor(sample(Math.round(x * 512), Math.round(y * 512), 260) * 3);
        const [east, north] = [from.x + (x - from.x) * share, from.y + (y - from.y) * share];
        const glyph = share < 1 ? "'" : ['.', ',', ':'][which]!;
        mark(glyph, east / wide, -north / tall, faded(GRAIN[which]!, night > 0.5 ? 1 : 0));
      }
    },
  };
}
