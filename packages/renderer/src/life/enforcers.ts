/**
 * The traffic enforcers who come when a junction's lights have no power (SPEC.md §4 "Traffic
 * enforcers"): one walks up from the curb, stands where nobody drives, has everybody stop, and waves
 * through one street after the other until the lights are back. Without dark lights nothing here runs,
 * and nobody's day is any different. Places are in meters of the tile.
 */
import type { Outings } from './outings';
import type { Voices } from './say';
import type { DarkLight, Light } from './signal-taps';
import type { Directed } from './signals';
import type { LifeEnv, Mover, TileLife } from './simulate';

/** What an enforcer asks of the world. */
export type EnforcerWorld = {
  clock(): number;
  tiles(): Iterable<TileLife>;
  owns(life: TileLife, at: { x: number; y: number }): boolean;
  /** Whether a vehicle is there to be seen. */
  shown(life: TileLife, m: Mover): boolean;
  /** The lights without power, and what an enforcer has their streets do. */
  dark(): readonly DarkLight[];
  direct(light: Light, directed: Directed | undefined): void;
  outings: Outings;
  voices: Voices;
};

export class Enforcers {
  constructor(private readonly world: EnforcerWorld) {}

  step(_dt: number, _env: Pick<LifeEnv, 'minutes'>, _zoom = Infinity) {
    if (!this.world.dark().length) return;
  }
  clear() {}
}
