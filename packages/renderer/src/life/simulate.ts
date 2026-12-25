/**
 * The life of the city, as the rest of the renderer imports it. The code is in two folders:
 * `tile/` has the agents of one map tile (`TileLife`), `world/` all tiles together (`LifeWorld`).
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
