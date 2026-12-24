/**
 * How traffic gets through a junction whose lights tell it nothing (SPEC.md §4 "Crossings and signals"):
 * without power, drivers hesitate, nose in and hold each other up, so its streets jam; at rest late at
 * night they slow down for the blinking amber and take turns. One that an enforcer directs is none of
 * these. In whose turn it is it goes by the rules of any junction without lights (junctions.ts).
 */
import type { Movement } from './junctions';
import type { Mover, TileLife } from './simulate';

export class UnlitJunctions {
  /** Whether a driver whose turn it could be doesn't dare to go yet. */
  waits(_life: TileLife, _m: Mover, _movement: Movement): boolean {
    return false;
  }
  /** How fast it goes up to one and across it at most, m/s; undefined as fast as it likes. */
  pace(_life: TileLife, _m: Mover): number | undefined {
    return undefined;
  }
}
