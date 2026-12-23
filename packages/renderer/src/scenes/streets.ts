/**
 * What is ridden through the streets of today: the map's own drawings of tricycles, motorcycles and
 * bicycles (drawings/figures/rides.ts).
 */
import type { SceneRide } from '@atlas/shared';
import { ARTS } from '../drawings/stamps';
import type { Pose } from './crafts';
import { facingOf, stepsOf } from './people';
import { scaleOf, type Ink, type Stage } from './stage';
import type { Vehicle } from './wheels';

type Ride = {
  /** m. */
  length: number;
  paints: readonly Ink[];
  /** How many times a second its rider pedals; else each keeps one drawing: alone, or with more. */
  pedals?: number;
  smokes?: true;
};
const RIDES: Readonly<Record<SceneRide, Ride>> = {
  tricycle: { length: 2.6, paints: [0x4d8df0, 0xf0503c, 0x4fbf6a, 0xffc83a], smokes: true },
  motorcycle: { length: 2, paints: [0xf0503c, 0x5f9ae0, 0xd8dce6, 0x9aa4b4] },
  bicycle: { length: 1.8, paints: [0x6fc07a, 0xe8b040, 0x8ab8e8], pedals: 3 },
};
const SHIRTS: readonly Ink[] = [0xffffff, 0xf2d24a, 0xf08fb0, 0x8fd0f0, 0xe8604a, 0xa8d878];
const HELMETS: readonly Ink[] = [0xe8604a, 0xd8dce6, 0x5f86d0, 0xf0c040, 0x8a7a6a];
/** How far ahead of it its lamp lights the street at night the most, and how far round that, m. */
const LAMP = { ahead: 5, reach: 7 };

const drawAs =
  (name: SceneRide, { paints, pedals }: Ride): Vehicle['draw'] =>
  (stage: Stage, { x, y, angle }: Pose, own, _gone, drives) => {
    const pick = <T>(list: readonly T[], tag: number) =>
      list[Math.floor(stage.dice(own, tag) * list.length)]!;
    const scale = scaleOf(stage);
    const drawings = ARTS[name];
    const [facing, turn] = facingOf(angle);
    const steps = stepsOf(drawings[scale] ?? drawings.at(-1)!, facing);
    const step = pedals ? (drives ? stage.beat(pedals, own / 7) : 0) : Math.floor(stage.dice(own, 7) * 2.4); // prettier-ignore
    const paint = { paint: pick(paints, 5), accent: pick(SHIRTS, 6), crown: pick(HELMETS, 8) };
    if (stage.night > 0.25 && !pedals)
      stage.glow(x + Math.cos(angle) * LAMP.ahead, y + Math.sin(angle) * LAMP.ahead, LAMP.reach, 0xffe8b0, 0.5 * stage.night); // prettier-ignore
    stage.art(`${name}${scale}/${facing}/${step % steps.length}`, steps[step % steps.length]!, x, y, paint, { turn }); // prettier-ignore
  };

/** As wheels.ts `VEHICLES` has them. */
export const STREETS = Object.fromEntries(
  Object.entries(RIDES).map(([name, ride]) => [
    name,
    { ...ride, draw: drawAs(name as SceneRide, ride) },
  ]),
) as unknown as Readonly<Record<SceneRide, Vehicle>>;
