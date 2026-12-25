/**
 * The life layer's simulation (SPEC.md §4 "Life layer"), as the rest of the renderer imports it:
 * vehicles, people, and boats moving along the lines of the tiles on screen, and flocks of birds
 * circling over parks, trees, and water. The code is in two folders: `tile/` has the agents of one
 * map tile (`TileLife`), `world/` all tiles together (`LifeWorld`). Agents live in tile units, per
 * tile; a tile's agents are spawned from a seed made of its key when it comes into view, so the same
 * tile always starts with the same agents. Pure TS: the renderer projects the agents onto the cell
 * grid (passes.ts `lifePass`).
 */
export { hashString, random } from './random';
export {
  type GroundAgent,
  type GroundGuard,
  type StepPass,
  type RoadManeuver,
  type Mover,
  type Arrival,
  type LifeEnv,
  type Walker,
  type Stall,
  type Gatherer,
  type Train,
  trainLength,
  type Parked,
} from './tile/actors';
export type { WorldGroundGuard, LifeTile, LifeWeather, ProcessionRun } from './world/shapes';
export { alongTrail, cutTrail, trainCars } from './tile/trains';
export type { Bird, Flock, BirdCover } from './tile/flock-shape';
export { TileLife } from './tile/tile-life';
export type { VisibleAgent, Known, LifeLineShape } from './visible-agent';
export { LifeWorld } from './world/life-world';
