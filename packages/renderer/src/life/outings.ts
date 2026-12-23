/**
 * People who come out for a moment to do one thing and go back: a neighbor with a bag for the
 * garbage truck, or one of a crew who gets down from it. They walk from one place to another over
 * open ground, stay for as long as it takes, and go back to where they came from.
 */
import type { PersonLook } from './people';
import type { Point } from './occupancy';
import type { StreetWork } from './street-works';
import type { TileLife } from './simulate';

export type Outing = {
  life: TileLife;
  /** Decides whatever is left to chance about them. */
  seed: number;
  /** Where they come out and go back to, and where they go, m in the tile. */
  from: Point;
  to: Point;
  /** What they turn to when they are there. */
  facing?: Point;
  /** Crew walk where they like, in the street too; neighbors only on open ground. */
  who: 'neighbor' | 'crew';
  look?: Partial<PersonLook>;
  /** They bring a bag, and leave it there. */
  bag?: true;
  work?: StreetWork;
  /** m/s on the way there; they walk back at their leisure. */
  pace: number;
  /** How long they stay, s. */
  stay: number;
};
