/**
 * The crew that mends a power line after a storm (SPEC.md §4 "Storms"): a line truck comes, stops by
 * the pole, somebody goes up in its basket, and it leaves again. The main thread keeps the brownout
 * (power.ts) and sends for them; they tell it how far they are.
 */
import type { LngLatBounds } from './procession';
import type { LifeEnv, LifeWorld, VisibleAgent } from './simulate';

/** Sent with every step from the moment a line is down until the crew is `done` or `refused`. */
export type RepairCall = {
  /** New for every one. */
  id: number;
  /** The pole that lost its line, and the middle of the street beside it, [lng, lat]. */
  at: readonly [number, number];
  street: readonly [number, number];
};
/** How far they are, with every frame while the call is sent. */
export type RepairReceipt = {
  id: number;
  /** `refused`: nobody can come. `done`: the line is up again, and they pack up. */
  state: 'coming' | 'working' | 'done' | 'refused';
};
/** A line truck's arm, as it is seen from above: where its basket is, [lng, lat], and whether they work on the line. */
export type Boom = { to: [number, number]; works: boolean };

export class LineRepair {
  receipt: RepairReceipt | undefined;

  constructor(private readonly world: LifeWorld) {}

  /** Who is called just now, if anyone. */
  answer(call: RepairCall | undefined) {
    this.receipt = call && { id: call.id, state: 'refused' };
  }
  step(dt: number, env: LifeEnv, zoom: number | undefined) {
    void [dt, env, zoom, this.world];
  }
  /** Adds whoever and whatever is to be seen of them. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    void [admitted, zoom, bounds, maxAgents];
  }
  clear() {
    this.receipt = undefined;
  }
}
