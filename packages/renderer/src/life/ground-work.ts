/** Work on a ground of its own (life/landfill/, life/building-ground/), as the simulation goes by it. */
import type { DialogueChoice, DialogueWork } from '@atlas/shared';
import type { LngLatBounds } from './procession';
import type { TapReply } from './tap';
import type { LifeEnv, VisibleAgent } from './simulate';

/** What may be said there, and whether anybody shows how they feel. */
export type GroundTalk = {
  lines: ReadonlyMap<DialogueWork, readonly DialogueChoice[]>;
  emoji: boolean;
};
export type GroundWork = {
  step(dt: number, env: LifeEnv, zoom?: number): void;
  /** Adds all there is to see of it. `present` has whoever is a vehicle be there for a click. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    present: (owner: object, agent: VisibleAgent) => VisibleAgent,
    talk?: GroundTalk,
  ): void;
  /** Somebody clicks on one of those there. */
  tapped(owner: object): TapReply | undefined;
  /** Whether a place is on ground that is closed to everybody else. */
  covers?(at: readonly [number, number]): boolean;
  clear(): void;
};
