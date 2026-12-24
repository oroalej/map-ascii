/** What rain and wind do to the river: rings where drops fall, and waves that take the boats along. */
import { mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveWeather } from '../weather';
import type { Course } from './course';
import { AFLOAT, within } from './glim';
import type { Fleet, Hull } from './fleet';

/** How far off their line the waves take a boat and its ropes in a storm, m, or a character of these. */
const TAKES = 0.7;
/** How far one is pushed at a place of the stage just now: neighbors together, and so a rope with its boats. */
export function swell({ time, wide, tall }: Stage, x: number, y: number, gale: number) {
  const far = gale * Math.max(TAKES, 0.8 * Math.min(wide, tall));
  return [
    far * Math.sin(x / 11 + y / 17 + time * 0.9),
    far * 0.8 * Math.sin(y / 9 - x / 19 + time * 1.15 + 2),
  ] as const;
}
/** How a boat rolls in it, radians: each by itself. */
export const rolls = (time: number, n: number, gale: number) => 0.16 * gale * Math.sin(time * 1.3 + n * 2.4); // prettier-ignore

/** A ring lasts so long, s, and there is one on so many m² of water in a downpour. */
const FALLS = 1.1,
  ROOM = 44;
const DROP: Ink = 0xb4d4ec,
  FADED: Ink = 0x35597e;
/** Rings on the water of the stretches on the screen: under the boats, which they never touch. */
export function drops(stage: Stage, course: Course, rain: number) {
  if (rain < 0.05 || !within(stage, 1.5)) return;
  const room = Math.max(ROOM, 24 * stage.wide * stage.tall);
  for (const [from, to] of course.seen) {
    // Stretch by stretch, so that they keep their places as the map pans.
    const long = 6;
    for (let k = Math.ceil(from / long); k * long < to; k++) {
      const { x, y, angle, half } = course.at(k * long);
      const count = ((long * 2 * half) / room) * rain;
      for (let i = 0; i < count; i++) {
        const own = k * 32 + i;
        if (i > count - 1 && stage.dice(own, 141) > count - i) continue;
        const turn = stage.time / FALLS + stage.dice(own, 142);
        const nth = Math.floor(turn) & 0xfff,
          age = turn % 1;
        const off = (2 * stage.dice(own * 7 + nth, 143) - 1) * (half - 1);
        const on = (stage.dice(own * 7 + nth, 144) - 0.5) * long;
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        const [col, row] = [Math.floor((x + cos * on - sin * off) / stage.wide), Math.floor((y + sin * on + cos * off) / stage.tall)]; // prettier-ignore
        const ink = mix(DROP, FADED, age);
        if (age < 0.25) stage.set(col, row, '.', ink, On.water);
        else if (age < 0.5) stage.set(col, row, 'o', ink, On.water);
        else {
          stage.set(col - 1, row, '(', ink, On.water);
          stage.clear(col, row, AFLOAT);
          stage.set(col + 1, row, ')', ink, On.water);
        }
      }
    }
  }
}

/** What share of the small boats goes ashore in a storm, and how much closer the others keep to the barge. */
const LEAVES = 0.45,
  CLOSER = 0.22;
/** How far a small boat has got on its way to the bank, 0-1: each leaves at its own moment. */
const ashore = (n: number, gale: number) => {
  // Every other one or so, and evenly along the fleet.
  const dice = (n * 0.618) % 1;
  return dice < LEAVES ? Math.min(1, Math.max(0, (gale - dice * 1.4) / 0.35)) : 0;
};
/** The same fleet in a storm. */
export function braved(fleet: Fleet, course: Course, { gale }: FestiveWeather): Fleet {
  const barge = fleet.hulls.find(({ of }) => of === 'barge');
  if (!gale) return fleet;
  const middle = barge && course.find(barge.at)[0];
  const hulls = fleet.hulls.flatMap((hull): Hull | Hull[] => {
    if (hull.of !== 'small') return hull;
    const gone = ashore(hull.n, gale);
    if (gone >= 1) return [];
    const [s, off] = course.find(hull.at);
    const near = middle === undefined ? s : middle + (s - middle) * (1 - CLOSER * gale);
    // Those far behind would have to hurry: only who is near it closes up.
    const to = Math.abs(near - s) < 25 ? near : s + Math.sign(near - s) * 25;
    const bank = course.halfAt(to) - 0.5;
    const aside = off + (Math.sign(off || 1) * bank - off) * gone;
    const [[ex, ey], [ax, ay]] = [hull.at, hull.ahead];
    const at = course.lngLat(to, aside);
    return { ...hull, at, ahead: [at[0] + ax - ex, at[1] + ay - ey] };
  });
  return { hulls, ropes: fleet.ropes };
}
