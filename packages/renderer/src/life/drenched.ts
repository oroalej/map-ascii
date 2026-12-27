/**
 * What a little cloud does to each it catches, once (SPEC.md §4 "Holds"): people hurry, cats bolt,
 * dogs shake themselves and sitting birds are off. Umbrellas, and who looks for cover, go by the
 * rain itself (interactions.ts).
 */
import { showerOver, type TileShower } from './cloudburst';
import { INTERACTIONS } from './interactions';
import type { Flock, Mover, TileLife } from './simulate';

export const DRENCHED = {
  /** Seconds: how long people hurry, wherever that takes them, and how long a dog shakes itself. */
  hurry: 2.5,
  shake: 1.2,
  /** So many of them complain. */
  complain: 3,
} as const;

/** What it goes by besides the tile. */
type Now = {
  clock: number;
  emojiClock: number;
  zoom: number;
  cellMeters: number;
  /** Whether they are there to be seen, and nobody has a hand on them. */
  free: (owner: Mover | Flock) => boolean;
};
type Caught = { known: WeakSet<Mover | Flock>; dogs: Set<Mover>; complained: number };

/** So many clouds are remembered. */
const MOST = 12;

export class Drenched {
  private readonly clouds = new Map<number, Caught>();
  private readonly shaking = new WeakMap<Mover, number>();

  shakes(dog: Mover, clock: number) {
    return (this.shaking.get(dog) ?? 0) > clock;
  }

  step(life: TileLife, now: Now) {
    for (const cloud of life.scenes.clouds) {
      const caught = this.clouds.get(cloud.id);
      if (cloud.rain >= INTERACTIONS.rainOn)
        this.rainOn(life, cloud, caught ?? this.met(cloud.id), now);
      // Once more when it is over, those still there.
      else if (caught)
        for (const dog of caught.dogs)
          if (life.movers.includes(dog)) {
            caught.dogs.delete(dog);
            if (showerOver(life.scenes.clouds, dog, 'wet') > 0) this.shake(life, dog, now.clock);
          }
    }
  }

  /** One that has gone a long way was many (touch/cloud.ts `rains`): the first are over. */
  private met(id: number): Caught {
    const caught: Caught = { known: new WeakSet(), dogs: new Set(), complained: 0 };
    this.clouds.set(id, caught);
    if (this.clouds.size > MOST) this.clouds.delete(this.clouds.keys().next().value!);
    return caught;
  }

  private rainOn(life: TileLife, cloud: TileShower, caught: Caught, now: Now) {
    const { known, dogs } = caught;
    const over = [cloud];
    const hit = (owner: Mover | Flock) =>
      !known.has(owner) && showerOver(over, owner) >= INTERACTIONS.rainOn && now.free(owner);
    for (const m of life.movers) {
      if ((m.kind !== 'person' && m.kind !== 'cat' && m.kind !== 'dog') || !hit(m)) continue;
      if (m.kind === 'person') {
        // Those under an umbrella walk on, and those at a visit or a crossing have to wait.
        if (!life.scenes.caught(m) || life.engaged(m)) continue;
        life.hurry(m, now.clock, DRENCHED.hurry);
        if (caught.complained++ < DRENCHED.complain)
          life.requestEmoji(m, 'person', 'rained', now.emojiClock);
      } else if (m.kind === 'cat') {
        life.bolt(m, cloud);
        life.pokeEmoji(m, 'cat', 'scared', now.emojiClock);
      } else {
        this.shake(life, m, now.clock);
        dogs.add(m);
      }
      known.add(m);
    }
    for (const flock of life.flocks)
      if ((flock.perched || flock.landed) && hit(flock)) {
        known.add(flock);
        life.frighten(flock, cloud, now.cellMeters, now.zoom);
      }
  }

  /** It stops for that where it can, unless it is coming along with the pointer. */
  private shake(life: TileLife, dog: Mover, clock: number) {
    this.shaking.set(dog, clock + DRENCHED.shake);
    if (dog.pointerDog || life.engaged(dog) || !life.canIdle(dog)) return;
    dog.pause = Math.max(dog.pause, DRENCHED.shake);
    dog.lying = false;
    dog.beat = undefined;
  }
}
