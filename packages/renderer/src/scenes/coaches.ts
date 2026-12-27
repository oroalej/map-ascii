/**
 * The first buses: a truck of the 1910s rebuilt, open on all sides, with one bench behind the other
 * and somebody on every place. Worked out for every character it covers (crafts.ts `carve`).
 */
import type { SceneCoach } from '@atlas/shared';
import { carve, hasShoulders, seated, type Dot, type Pose, type Size } from './crafts';
import { headlamp } from './rails';
import { dimmed, mix, type Ink, type Stage } from './stage';
import type { Vehicle } from './wheels';

const BUS: Size = [8.4, 2.6];
/** From its tail to its front, m from its middle: where its benches begin and its hood does. */
const BENCHES = -3.9,
  HOOD = 2.5;
/** From one bench to the next, how much of that is the back of it, and how broad a place is, m. */
const BENCH = 1.25,
  BACK = 0.42,
  PLACE = 0.55;
/** Half as broad as its hood, as far as its open sides are from its middle, and where a wheel is, m. */
const NARROW = 0.75,
  SIDE = 0.8,
  WHEEL = 3.1;
/** While it waits its places fill up within so many s; some are taken when a scene begins. */
const FILLS = 8,
  TAKEN = 0.3;

const PAINT = 0xe85a34,
  WOOD = 0xa87848,
  BRASS = 0xffcf5a,
  RUBBER = 0x8a8f9c;
const SHIRTS: readonly Ink[] = [
  0xffffff, 0xf0e2bc, 0x8fc0f0, 0xf2d24a, 0xf0a0b0, 0xa8d090, 0xd8b088,
];

/** What is `u` m ahead of its middle and `v` m to its right; `n` tells it from the next one. */
function busAt(stage: Stage, n: number, waits: boolean, u: number, v: number): Dot | undefined {
  const off = Math.abs(v);
  if (u > HOOD) {
    // A narrow hood with a brass radiator, and a wheel on either side of it.
    if (off > NARROW + stage.wide * 0.2) return Math.abs(u - WHEEL) < 0.5 ? ['0', RUBBER] : undefined; // prettier-ignore
    return u > BUS[0] / 2 - 0.5 ? ['H', BRASS] : ['#', off < 0.3 ? mix(PAINT, 0xffffff, 0.3) : PAINT]; // prettier-ignore
  }
  if (u < BENCHES) return ['#', dimmed(PAINT, 0.2)];
  const bench = Math.floor((u - BENCHES) / BENCH);
  const back = u - BENCHES - bench * BENCH < BACK;
  if (off > SIDE) return [back ? 'H' : '#', back ? mix(PAINT, 0xffffff, 0.25) : PAINT];
  if (back) return ['H', WOOD];
  const place = n * 64 + bench * 8 + Math.floor((v + SIDE) / PLACE);
  if (waits && stage.dice(place, 73) > TAKEN + stage.time / FILLS) return ['=', dimmed(WOOD, 0.2)];
  const shirt = SHIRTS[Math.floor(stage.dice(place, 71) * SHIRTS.length)]!;
  // From close by their shoulders show behind their heads: there is no room for them beside those.
  const close = hasShoulders(stage);
  if (close && u - BENCHES - bench * BENCH < (BACK + BENCH) / 2) return ['8', dimmed(shirt, 0.15)];
  if (stage.dice(place, 72) < 0.4) return ['O', 0xffd070];
  return ['@', close ? 0xd09060 : mix(0xd09060, shirt, 0.6)];
}

/** As wheels.ts `VEHICLES` has them. */
export const COACHES: Readonly<Record<SceneCoach, Vehicle>> = {
  'open-bus': {
    length: BUS[0],
    draw(stage: Stage, lies: Pose, own: number, _gone: number, drives: boolean) {
      const pose = seated(stage, lies, BUS);
      if (stage.night > 0.25) headlamp(stage, pose, BUS[0] / 2);
      carve(stage, pose, [BUS[0] + 0.8, BUS[1] + 0.8], () => [' ', 0]);
      carve(stage, pose, BUS, (u, v) => busAt(stage, own & 63, !drives, u, v));
    },
  },
};
