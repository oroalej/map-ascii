/**
 * Petting a cat or a dog (SPEC.md §4 "Holds"): it lies down, and is friendly for a while afterwards.
 * Where animals may go, and what they wait for, stays in `simulate.ts`.
 */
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

/** Whatever it was at, it lies down here. */
function lieDown(pet: Mover) {
  pet.lying = true;
  pet.grooming = false;
  pet.pause = pet.v = pet.trot = 0;
  pet.beat = pet.turning = pet.momentFacing = pet.pointerDog = undefined;
}

export class Petting {
  /** Cats that were petted, and until when they are fond of the visitor. */
  readonly fond = new Map<Mover, number>();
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
    if (pet.kind === 'cat') this.fond.set(pet, up + PETTING.fond);
    if (mouse) called.invite(pet, up, pet.kind === 'cat' ? PETTING.follow.seconds : undefined);
  }

  /** Whether a click on this cat is still one it likes, which uses that up. */
  likes(cat: Mover) {
    return this.fond.delete(cat);
  }

  tick(clock: number) {
    for (const [cat, until] of this.fond) if (until <= clock) this.fond.delete(cat);
  }

  clear() {
    this.now = undefined;
    this.fond.clear();
  }
}
