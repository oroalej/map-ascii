/**
 * How animals take a click (SPEC.md §4 "Taps"): a cat bolts, a dog comes along with the pointer, and
 * birds scatter. Where they may go, and what they wait for, stays in `simulate.ts`.
 */
import type { BirdFlight } from './bird-flight';
import type { Mover } from './simulate';

export const STARTLE = {
  /** A cat runs so long, s, and so fast, m/s; then it sits and watches a while, s. */
  cat: { seconds: 3, pace: 3.5, wary: 8 },
  /**
   * A dog comes along so long, s; another click starts that over. Clicks at most `patience` s apart
   * add up, and try it.
   */
  dog: { seconds: 15, patience: 5 },
  /** Birds keep at least this far from where the click was, m, for so long, s. */
  birds: { reach: 8, seconds: 2.5 },
  /** How far from its trunk a click on a crown is still on that tree, m: most are 8 m across. */
  crown: 5,
  /** How long a carabao that stops for a click stands, s. */
  carabao: 3,
  /** The bubble that answers a click is gone after this, s, and the next can show. */
  bubble: 2.6,
} as const;

/** A cat on the run from where it was clicked, in tile units, for `left` more seconds. */
export type Bolt = {
  x: number;
  y: number;
  left: number;
  /** It has turned away from there, if it had to. */
  off?: boolean;
};

/** A sitting bird is off, away from `from`, still slow. */
export function burst(bird: BirdFlight, from: { x: number; y: number }) {
  const away = Math.hypot(bird.x - from.x, bird.y - from.y);
  const angle = away ? Math.atan2(bird.y - from.y, bird.x - from.x) : bird.phase * 2 * Math.PI;
  bird.hx = Math.cos(angle);
  bird.hy = Math.sin(angle);
  bird.speed *= 0.3;
}

type Call = { at: number; clicks: number; greets: boolean; touch: boolean; seconds?: number };

/** Dogs that were clicked a little while ago, and pets that were petted: they come along with the pointer. */
export class CalledDogs {
  private readonly calls = new Map<Mover, Call>();

  /** Counts a click at `clock`, s, and says how many in a row that makes. */
  click(dog: Mover, clock: number, touch: boolean) {
    const last = this.calls.get(dog);
    const clicks = last && clock - last.at <= STARTLE.dog.patience ? last.clicks + 1 : 1;
    this.calls.set(dog, { at: clock, clicks, greets: clicks < 3, touch });
    return clicks;
  }

  /** One that was petted comes along from `clock` on, and has no click counted against it. */
  invite(pet: Mover, clock: number, seconds?: number) {
    this.calls.set(pet, { at: clock, clicks: 0, greets: true, touch: false, seconds });
  }

  forget(pet: Mover) {
    this.calls.delete(pet);
  }

  /** Who still comes along. */
  coming(clock: number) {
    for (const [dog, { at, seconds = STARTLE.dog.seconds }] of this.calls)
      if (clock - at >= seconds) this.calls.delete(dog);
    return [...this.calls.keys()];
  }

  /**
   * In how many seconds it shows that it is happy, once for each click it didn't mind: when it sits at
   * the pointer, or where it is after a touch, which leaves no pointer to go to.
   */
  greeting(dog: Mover, clock: number) {
    const call = this.calls.get(dog);
    if (!call?.greets || !(call.touch || dog.pointerDog === 'sit')) return;
    call.greets = false;
    return Math.max(0, call.at + STARTLE.bubble - clock);
  }

  clear() {
    this.calls.clear();
  }
}
