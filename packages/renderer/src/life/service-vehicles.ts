/**
 * Vehicles that the city sends to work on its streets: one drives in from outside the view, stops
 * by the curb with its hazard lights on, stays as long as the work takes, and drives on, until it is
 * out of sight again. In traffic it is a vehicle like any other. What is done at a stop is up to
 * whoever sent it (life/garbage-round.ts).
 */
import type { Mover, TileLife } from './simulate';
import type { ServiceCraft } from './vehicles';

export type ServiceOrder = {
  /** Stable for as long as it is the same job; one vehicle to an id. */
  id: string;
  craft: ServiceCraft;
  paint: number;
  /** Decides whatever is left to chance about it. */
  seed: number;
  /**
   * Where to stop next, asked when it comes in and after each stop. Without a place it drives on
   * and is asked again later; `done` has it leave.
   */
  next(run: ServiceRun): ServiceStop | 'on' | 'done';
};

export type ServiceStop = {
  /** On a street, or beside it: it stops at the right-hand curb nearest to this, [lng, lat]. */
  at: readonly [number, number];
  /** How long it stands there, s. `Infinity`: until `release`. */
  seconds: number;
};

/** A vehicle at its job. */
export type ServiceRun = {
  readonly id: string;
  readonly order: ServiceOrder;
  /** Where it is by now: the tile it belongs to, and itself. Both can change from step to step. */
  life: TileLife;
  mover: Mover;
  /** On its way, or standing at its stop, for so many seconds by now. */
  stop?: ServiceStop;
  standing?: number;
  /** How many stops it has made. */
  made: number;
  /** It has left for good, or never found a way in: nothing more comes of this order. */
  over?: 'done' | 'no-way';
};

export type ServiceBody = {
  /** Its middle, m in its tile, its way, and its size. */
  x: number;
  y: number;
  hx: number;
  hy: number;
  length: number;
  width: number;
};
