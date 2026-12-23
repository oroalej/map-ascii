/**
 * Petting a cat or a dog (SPEC.md §4 "Holds"): it lies down, and is friendly for a while afterwards.
 * Where animals may go, and what they wait for, stays in `simulate.ts`.
 */
import { DOG } from './config';
import type { Mover } from './simulate';
import type { CalledDogs } from './startle';

export const PETTING = {
  /** It stays down so long once the visitor lets go, s. */
  after: 1.8,
  /** The first heart comes after so long, and the next ones so far apart, s. */
  heart: 0.5,
  again: 3,
  /** A cat minds neither the mouse nor one more click for so long, s. */
  fond: 60,
  /** A cat comes along with the mouse for so long, s, and at this pace, m/s. */
  follow: { seconds: 8, pace: 1.2 },
  /** A mouse that stirs up more wind than this (life/pointer.ts, 0–1) sends a resting cat running. */
  startles: 0.5,
} as const;

type Pet = Mover & { kind: 'cat' | 'dog' };
export const isPet = (m: Mover): m is Pet => m.kind === 'cat' || m.kind === 'dog';

/** How fast one that comes along with the visitor goes, m/s. */
export const leadPace = (kind: Mover['kind']) =>
  kind === 'cat' ? PETTING.follow.pace : DOG.trot.speed;

/** Whatever it was at, it lies down here. */
function lieDown(pet: Mover) {
  pet.lying = true;
  pet.grooming = false;
  pet.pause = pet.v = pet.trot = 0;
  pet.beat = pet.turning = pet.momentFacing = pet.pointerDog = undefined;
}

export class Petting {
  /** Cats that were petted: until when they are fond of the visitor, and whether they were clicked since. */
  readonly fond = new Map<Mover, { until: number; clicked: boolean }>();
  private now?: { pet: Pet; mouse: boolean; heart: number };

  /** The one under the visitor's hand. */
  get pet() {
    return this.now?.pet;
  }

  begin(pet: Pet, mouse: boolean, clock: number) {
    lieDown(pet);
    this.now = { pet, mouse, heart: clock + PETTING.heart };
  }

  /** Whether it is time for a heart. */
  heart(clock: number) {
    if (!this.now || clock < this.now.heart) return false;
    this.now.heart = clock + PETTING.again;
    return true;
  }

  /** Let go: it gets up in a moment, and then comes along with a mouse. A finger leaves none. */
  end(called: CalledDogs, clock: number) {
    const { pet, mouse } = this.now!;
    this.now = undefined;
    const up = clock + PETTING.after;
    if (pet.kind === 'cat') this.fond.set(pet, { until: up + PETTING.fond, clicked: false });
    if (mouse) called.invite(pet, up, pet.kind === 'cat' ? PETTING.follow.seconds : undefined);
  }

  /** Whether a click on this cat is the one it likes. The next one is too much, and ends all fondness. */
  likes(cat: Mover) {
    const fond = this.fond.get(cat);
    if (fond && !fond.clicked) return (fond.clicked = true);
    this.fond.delete(cat);
    return false;
  }

  tick(clock: number) {
    for (const [cat, { until }] of this.fond) if (until <= clock) this.fond.delete(cat);
  }

  clear() {
    this.now = undefined;
    this.fond.clear();
  }
}
