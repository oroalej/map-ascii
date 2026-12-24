/**
 * Whoever comes to a house on fire (SPEC.md §4 "House fires"): neighbors run out, some with buckets,
 * fire trucks race in with their sirens on and stop near it, and their crews put it out. The main
 * thread keeps the fire itself (fire/fires.ts) and sends for them; they tell it how much water they
 * bring.
 */
import type { FireCall, FireReceipt } from './fire-call';
import type { LngLatBounds } from './procession';
import type { LifeWorld, VisibleAgent } from './simulate';

export class FireCrew {
  receipt: FireReceipt | undefined;

  constructor(private readonly world: LifeWorld) {}

  /** The fire there is just now, if there is one. */
  answer(call: FireCall | undefined) {
    void this.world;
    this.receipt = call && { id: call.id, state: call.scout ? 'able' : 'called', water: 0 };
  }
  step(dt: number) {
    void dt;
  }
  /** What of it is to be seen that the simulation doesn't move by itself. */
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
