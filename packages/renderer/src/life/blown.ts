/**
 * Whom the visitor's gust catches (touch/gust.ts): someone who goes the way it blows may lose their
 * hat and run after it, and the others stand and hold on to their head. Simulate.ts knows who they
 * are and moves them.
 */
import { headwear, whoIs } from './headwear';
import type { VisibleAgent } from './simulate';

export const BLOWN = {
  /** It has to blow this hard where someone is. */
  from: 0.25,
  /** How much of its way is theirs, for a hat to fly ahead of them. */
  with: 0.2,
  /** How many hats one gust takes, and for how long, s. */
  hats: 3,
  flies: 3.2,
  /** How long the others hold on to their head, s, where there is so much room to stand, m. */
  holds: 1.5,
  roomM: 1.5,
  /** How many of them say so. */
  moods: 3,
} as const;

/** Whether the wind gets at them: on foot, and not under an umbrella. */
export const outInWind = ({ kind, vehicle, prop, aboard, peddler, event, people }: VisibleAgent) =>
  kind === 'person' &&
  !vehicle &&
  !prop &&
  !aboard &&
  !peddler &&
  !event &&
  !!people?.every(({ figure, canopy }) => figure !== 'umbrella' && !canopy);

/** Which of them has a hat to lose, if anyone: a tray holds on to the one under it. */
export function hatOn(agent: VisibleAgent): number | undefined {
  const of = agent.people?.findIndex(
    (look, i) =>
      look.figure !== 'head-tray' && headwear(look.figure, look.kind, whoIs(agent, look, i)),
  );
  return of === -1 ? undefined : of;
}

/** Everyone the gusts have caught, for as long as it shows. `clock` is the simulation's, s. */
export class Blown {
  private roll: number | undefined;
  private met = new WeakSet<object>();
  private hats = 0;
  private moods = 0;
  private readonly caught = new Map<object, { from: number; until: number; of?: number }>();

  /** Whether the gust `roll` gets to `owner` just now: once each, and not while an earlier one shows. */
  meets(owner: object, roll: number, clock: number): boolean {
    if (roll !== this.roll) {
      this.roll = roll;
      this.met = new WeakSet();
      this.hats = this.moods = 0;
    }
    if (this.met.has(owner)) return false;
    this.met.add(owner);
    return !this.shows(owner, clock);
  }
  /** Takes the hat of the `of`th of them, unless it has taken enough. */
  takes(owner: object, of: number, clock: number): boolean {
    if (this.hats >= BLOWN.hats) return false;
    this.hats++;
    this.caught.set(owner, { of, from: clock, until: clock + BLOWN.flies });
    return true;
  }
  /** They hold on to their head; whether they are among the few who say so. */
  holds(owner: object, clock: number): boolean {
    this.caught.set(owner, { from: clock, until: clock + BLOWN.holds });
    return this.moods++ < BLOWN.moods;
  }
  look(owner: object, clock: number): Pick<VisibleAgent, 'hat' | 'brace'> | undefined {
    const it = this.shows(owner, clock);
    if (!it) return;
    if (it.of === undefined) return { brace: true };
    return { hat: { of: it.of, at: (clock - it.from) / (it.until - it.from) } };
  }
  /** Nobody shows anything any more. */
  over(clock: number): boolean {
    for (const { until } of this.caught.values()) if (clock < until) return false;
    return true;
  }
  private shows(owner: object, clock: number) {
    const it = this.caught.get(owner);
    return it && clock < it.until ? it : undefined;
  }
}
