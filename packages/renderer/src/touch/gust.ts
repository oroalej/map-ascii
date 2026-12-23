/**
 * The gust a quick drag makes (SPEC.md §4 "Taps"): once let go, a front of wind sets off where the
 * drag began and rolls along it, on past its end. What stands there bends as it does in the breeze of
 * the pointer (life/gusts.ts); what it picks up flies by itself (touch/flying.ts).
 */
import { localMetricProjection } from '@atlas/shared';
import { metersPerCssPx } from '../grid';
import type { CursorGust } from '../life/pointer';
import { between, characterMeters, easeOut } from './ink';

type LngLat = readonly [number, number];

export const ROLL = {
  /** How long it rolls, s, and how long it takes to get up. */
  seconds: 3.2,
  rises: 0.15,
  /** The next one has to wait this long, s. */
  every: 1.2,
  /** How far it goes: so many CSS px, or so many times as far as the drag. */
  reach: 620,
  past: 1.25,
  /** Half its width, characters, and at least so many m. */
  half: 12,
  leastM: 6,
  /** How hard it blows, for a drag of these speeds, CSS px a ms. */
  strength: [1.1, 1.4],
  speeds: [1.2, 3.5],
} as const;

/** Quick at first, then slower. */
const SLOWS = 1.6;

/** One gust on its way: where it set off, and the way it goes, east and south. */
export type Roll = {
  id: number;
  from: LngLat;
  dir: readonly [number, number];
  /** How far it goes in all, and half its width, m. */
  length: number;
  radiusM: number;
  strength: number;
};

/** Where it is so many m along its way and aside of it, to the right. */
export const placeOn = ({ dir }: Pick<Roll, 'dir'>, along: number, aside = 0) =>
  [dir[0] * along - dir[1] * aside, dir[1] * along + dir[0] * aside] as const;
/** The middle of its way. */
export const middleOf = (roll: Roll): [number, number] => {
  const [east, south] = placeOn(roll, roll.length / 2);
  return localMetricProjection(roll.from).from([east, -south]);
};
/** How far along its way it is, m, so many seconds after it set off, and when it gets somewhere. */
export const frontAt = ({ length }: Roll, age: number) =>
  length * easeOut(age / ROLL.seconds, SLOWS);
export const reachedAt = ({ length }: Roll, along: number) =>
  ROLL.seconds * easeOut(along / length, 1 / SLOWS);

export class RollingGust {
  private serial = 0;
  private roll: (Roll & { born: number }) | undefined;

  /** Sets one off for a drag between two places on the ground; not while the last has only just begun. */
  blow(from: LngLat, to: LngLat, speed: number, zoom: number, now: number): Roll | undefined {
    if (this.roll && now - this.roll.born < ROLL.every * 1000) return;
    const [east, north] = localMetricProjection(from).to(to);
    const dragged = Math.hypot(east, north);
    if (!dragged) return;
    const [slow, fast] = ROLL.speeds;
    const [wide] = characterMeters({ at: from }, { zoom });
    this.roll = {
      id: ++this.serial,
      born: now,
      from,
      dir: [east / dragged, -north / dragged],
      length: Math.max(
        ROLL.reach * metersPerCssPx({ lng: from[0], lat: from[1], zoom }),
        ROLL.past * dragged,
      ),
      radiusM: Math.max(ROLL.leastM, ROLL.half * wide),
      strength: between(ROLL.strength, Math.min(1, Math.max(0, (speed - slow) / (fast - slow)))),
    };
    return this.roll;
  }

  /** The front where it is at `now`: up at once, and out over the last third. */
  now(now: number): CursorGust | undefined {
    const { roll } = this;
    if (!roll) return;
    const age = Math.max(0, now - roll.born) / 1000;
    if (age >= ROLL.seconds) return;
    const [east, south] = placeOn(roll, frontAt(roll, age));
    return {
      lngLat: localMetricProjection(roll.from).from([east, -south]),
      dir: roll.dir,
      strength: roll.strength * Math.min(1, age / ROLL.rises, 3 * (1 - age / ROLL.seconds)),
      radiusM: roll.radiusM,
      roll: roll.id,
    };
  }

  clear() {
    this.roll = undefined;
  }
}
