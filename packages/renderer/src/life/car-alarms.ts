/**
 * Alarms of parked cars that a close strike of lightning sets off (SPEC.md §4 "Noise"): one after
 * another as the thunder gets to them, each for a time of its own, so that they stop one by one. Their
 * lamps blink no faster than any car's hazard lights (`hazard`), and only once the light of the strike is
 * gone, for nothing on the map may brighten more than twice in a second; while the next strike lights
 * up they stay dark (lamps.ts `doused`). A click turns one off.
 */
import { heardIn, type Noise } from './noise';
import { sample } from './random';
import type { Parked, TileLife } from './simulate';

export const CAR_ALARMS = {
  /** How near the bolt has to be, m: right there this share of the cars goes off, and at the edge none. */
  reach: 700,
  share: 0.6,
  /** So many at most, and none of them before this, s. */
  most: 5,
  after: [0.9, 2.4],
  /** How long they go on, s. */
  lasts: [8, 27],
  /** Somebody nearby has had enough of it by then, s, from so near, m. */
  bothers: [3, 6],
  near: 22,
  /** A car says so in a bubble at once and then every so often, s. */
  says: 6.5,
} as const;
const TAG = 419;

export type AlarmWorld = {
  /** The parked cars in view whose alarm may go, with how far they are from a place, m. */
  cars(from: Noise): { life: TileLife; car: Parked; meters: number }[];
  /** The alarm of one goes from then until then, on the clock that `step` has. */
  ring(car: Parked, from: number, until: number): void;
  hush(car: Parked): void;
  says(life: TileLife, car: Parked): void;
  /** Whoever is near is bothered. */
  bothers(life: TileLife, car: Parked, reach: number): void;
};
type Ringing = {
  life: TileLife;
  car: Parked;
  from: number;
  until: number;
  says: number;
  bothers: number;
};

export class CarAlarms {
  private serial = 0;
  private ringing: Ringing[] = [];

  /** Whether any alarm goes, or is about to. */
  get going(): boolean {
    return this.ringing.length > 0;
  }

  private within([least, most]: readonly [number, number]): number {
    return least + (most - least) * sample(this.serial++, 0, TAG);
  }

  hear(world: AlarmWorld, noise: Noise, clock: number) {
    if (noise.kind !== 'thunder') return;
    const { reach, share, most, after, lasts, bothers } = CAR_ALARMS;
    const near = world
      .cars(noise)
      .filter(({ car, meters }) => {
        if (this.ringing.some((one) => one.car === car)) return false;
        return sample(this.serial++, 0, TAG) < share * (1 - meters / reach);
      })
      .sort((a, b) => a.meters - b.meters)
      .slice(0, Math.max(0, most - this.ringing.length));
    for (const { life, car, meters } of near) {
      const from = clock + heardIn(noise, meters) + this.within(after);
      const until = from + this.within(lasts);
      this.ringing.push({
        life,
        car,
        from,
        until,
        says: from,
        bothers: from + this.within(bothers),
      });
      world.ring(car, from, until);
    }
  }

  step(world: AlarmWorld, clock: number) {
    if (!this.ringing.length) return;
    this.ringing = this.ringing.filter(({ until }) => clock < until);
    for (const one of this.ringing) {
      if (clock >= one.says) {
        one.says = clock + CAR_ALARMS.says;
        world.says(one.life, one.car);
      }
      if (clock >= one.bothers) {
        one.bothers = Infinity;
        world.bothers(one.life, one.car, CAR_ALARMS.near);
      }
    }
  }

  /** The visitor clicked one: whether its alarm went, and stops. */
  hush(world: Pick<AlarmWorld, 'hush'>, car: object, clock: number): boolean {
    const i = this.ringing.findIndex((one) => one.car === car && clock >= one.from);
    if (i < 0) return false;
    world.hush(this.ringing[i]!.car);
    this.ringing.splice(i, 1);
    return true;
  }

  clear() {
    this.ringing = [];
  }
}
