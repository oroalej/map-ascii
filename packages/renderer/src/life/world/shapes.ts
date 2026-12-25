/** What the parts of the world pass to each other. */
import type { EventTime } from '@atlas/shared';
import type { TileId } from '../../tiles';
import type { ContinuityRejection } from '../diagnostics';
import type { MetricFrame } from '../frames';
import type { LifeGeometry } from '../geometry';
import type { YieldHooks } from '../interactions';
import type { KiteDay } from '../kite-day';
import type { LaneTerrain } from '../lane-clearance';
import type { Body, PolygonIndex } from '../occupancy';
import type { PedestrianView } from '../pedestrians';
import type { RoadAccess } from '../terrain';
import type { GroundAgent, Mover } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import type { LifeWorld } from './life-world';

export type WorldGroundGuard = ((
  life: TileLife,
  owner: GroundAgent,
  before?: GroundAgent,
  ignore?: object,
  reserve?: boolean,
  identity?: GroundAgent,
  reject?: (reason: ContinuityRejection) => void,
  previousLife?: TileLife,
) => boolean) &
  Required<YieldHooks<[life: TileLife]>> & {
    eventDenied(owner: object): boolean;
    parkedAhead(life: TileLife, trial: Mover, standing?: boolean): boolean;
    makeRoomBehind(life: TileLife, trial: Mover): void;
    /**
     * Has whoever stands in the way of that pose in the next tile back up, if it waits behind `m` or
     * for the junction that `m` is in, or else `m` itself.
     */
    makeWayOut(life: TileLife, trial: Mover, m: Mover, source: TileLife): void;
    remove(owner: object): void;
    reserveSeam(life: TileLife, preview: Mover, identity: Mover): void;
    clearSeam(
      life: TileLife,
      preview: Mover,
      identity: Mover,
      reject?: (reason: ContinuityRejection) => void,
    ): boolean;
    roadQueue(life: TileLife, preview: Mover, identity: Mover): boolean;
    pedestrians(life: TileLife): PedestrianView;
    pointerPeople(at: readonly [number, number], radiusM: number): ReadonlySet<object>;
  };

/** Agents this far outside the view's bounds still move, m, so those panned into view are. */
export const STEP_MARGIN_M = 100;

/**
 * Vehicles this close to that margin may be past it a step later, m; those who drive in start a `gap`
 * further in. Nobody `near` the view leaves the map or drives in.
 */
export const RIM = { band: 10, near: 30, gap: 1 };

export type LifeTile = { key: string; tile: TileId; life: LifeGeometry };

export type LifeHistory = { ceded: TileId[]; quotas: Partial<Record<Mover['kind'], number>> };

export type LifeDonor = {
  key: string;
  life: TileLife;
  masks: readonly TileId[];
  movers: readonly Mover[];
};

/** The weather people react to: how hard it rains (0–1) and the sun's altitude (degrees). */
export type LifeWeather = {
  rain: number;
  /** How wet the streets are, 0–1 (life/rain.ts), if not as wet as it rains. */
  wet?: number;
  sunAltitude: number;
  /** Shared time for stateless actors (life/dismissal.ts, life/flyways.ts, life/kites.ts). */
  field?: {
    time: number;
    /** The way the season's wind blows. */
    wind?: readonly [number, number];
    /** Local minutes past midnight, for those that keep to the clock. */
    minutes?: number;
    /** Minutes since classes ended, while school is letting out (rhythm.ts `dismissalNow`). */
    dismissal?: number;
    /** For the kites over the fields (life/kites.ts), which need the `minutes` too. */
    kites?: KiteDay;
  };
};

/** The procession under way: which, how far through (0–1), and whether it is the live one. */
export type ProcessionRun = { id: string; progress: number; live: boolean; time?: EventTime };

export type GroundTerrain = {
  key: string;
  seasonalKey: string;
  blocked: PolygonIndex;
  hardBlocked: PolygonIndex;
  vehicleBlocked: PolygonIndex;
  seasonal: PolygonIndex;
  water: PolygonIndex;
  roadAccess: RoadAccess;
  trees: PolygonIndex;
  origins: Map<TileLife, { x: number; y: number; scale: number }>;
  /** What all of this is measured in (`sharedFrame`). */
  ref?: MetricFrame;
};

/** What stands along a tile's streets, and all that says whether it is still the same. */
export type LaneReader = {
  /** Where the obstacles are looked up: the last world that found them unchanged. */
  world: LifeWorld;
  ref: MetricFrame | undefined;
  origin: string;
  sources: TileLife[];
  seasonal: string;
  parking: string;
  parked: readonly Body[];
  closure: PolygonIndex | undefined;
  reader: LaneTerrain;
};
