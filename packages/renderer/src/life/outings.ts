/**
 * People who come out for a moment to do something and go back: a neighbor with a bag for the
 * garbage truck, or some of a crew who get down from it. They walk from place to place, stay at each
 * for as long as it takes, and go back to where they came from.
 */
import type { PersonLook } from './people';
import type { Point } from './occupancy';
import type { StreetWork } from './street-works';
import type { TileLife } from './simulate';

export type OutingStop = {
  /** Where they go, m in the tile, and what they turn to when they are there. */
  to: Point;
  facing?: Point;
  /** m/s on the way there. */
  pace: number;
  /** How long they stay, s. `Infinity`: until `onward`. */
  stay: number;
  work?: StreetWork;
  /** They have a bag on the way there, and leave it there. */
  bag?: true;
};
export type Outing = {
  life: TileLife;
  /** Decides whatever is left to chance about them. */
  seed: number;
  /** Where they come out and go back to, m in the tile. */
  from: Point;
  /** One after another; then they go home, at `pace`, m/s. */
  stops: readonly OutingStop[];
  pace: number;
  /** Crew walk where they like, in the street too; neighbors only on open ground. */
  who: 'neighbor' | 'crew';
  /** Who they are: one, or up to four who go as one body, each with their own place in it. */
  looks: readonly Partial<PersonLook>[];
};
/** How it goes, for whoever sent them. */
export type OutingState = {
  /** `lost`: there was no way, or they gave up; they are on their way back, or gone. */
  state: 'going' | 'there' | 'home' | 'over' | 'lost';
  /** The stop they are at or on the way to. */
  stop: number;
  /** Where they are, m in the tile, and which way they face. */
  x: number;
  y: number;
  hx: number;
  hy: number;
};
