/**
 * What a storm leaves to be seen on the streets besides the water itself, drawn in single characters
 * like whatever answers a click (touch/touches.ts) and simulated by nobody. Each sight keeps count of
 * its own things, and says at every frame what of them is to be drawn.
 */
import type { StreetFixture } from '../life/fixtures';
import type { LifeGeometry } from '../life/geometry';
import type { LngLatBounds } from '../life/procession';
import type { VisibleAgent } from '../life/simulate';
import type { Meters, skyAnchor } from '../life/sky';
import type { WindNow } from '../life/wind';
import type { StreetTile } from '../power/block';
import type { Outage } from '../power/outage';
import type { Readback } from '../readback';
import type { SoundingPlace } from '../surroundings';
import type { Tilt } from '../tilt';
import type { GroundFrame } from '../touch/ground';
import type { LiveTouch } from '../touch/touches';
import { type Shed, stepShed } from './carpet';

export type WideStreets = StreetTile & {
  life: Pick<LifeGeometry, 'widths' | 'areas' | 'packedAreas' | 'roadTrees'>;
};
export type Flowing = { way: readonly [number, number]; pace: number; aside: number };
/** What the map is like in this frame, for whatever a storm shows there. */
export type SightScene = {
  /** `performance.now()`, ms; Life's clock, s; and how long the last frame was ago, s. */
  now: number;
  time: number;
  dt: number;
  camera: { lng: number; lat: number; zoom: number };
  bounds: LngLatBounds;
  /** How far buildings lean away from the middle, if they do. */
  tilt?: Tilt | undefined;
  /** Where the building stands that shows at a place, both in m from the middle of the view, if one does and that is known. */
  seen?: ((at: Meters) => Meters | undefined) | undefined;
  /** 0 by day, 1 in the dark. */
  night: number;
  /** Life goes on, in today's city; and a storm blows. */
  lively: boolean;
  storm: boolean;
  /** How hard it rains, 0-1. */
  rain: number;
  /** How high the water stands in the low streets, 0-1, and how deep at a place, m, 0 where it is dry. */
  level: number;
  depth: (lng: number, lat: number) => number;
  /**
   * Which way that goes in the street there or `beside` it, m, a unit vector east and south; how fast,
   * m/s; and how far to the right of the street's middle the place is, m. Nothing where nobody knows.
   */
  flow?: (lng: number, lat: number, beside: number) => Flowing | undefined;
  /** The wind, and how far its gusts have come (life/gusts.ts `gustAt`), in the meters of `anchor`. */
  wind: WindNow | null;
  gustOffset: Meters;
  anchor: ReturnType<typeof skyAnchor>;
  /** The streets of the whole window, and how wide they are. */
  streets: () => readonly WideStreets[];
  /** Everybody as they are drawn. */
  agents: readonly VisibleAgent[];
  /** The block that has no power, if one hasn't. */
  outage?: Outage | undefined;
  /** What the ground round a place is read back from (touch/ground.ts), once there is a picture of it. */
  ground: (
    at: readonly [number, number],
  ) => { reads: Pick<Readback, 'request'>; frame: GroundFrame } | undefined;
  /** What stands beside the streets, as it is now; and the roofs' paints. */
  fixtures: () => readonly StreetFixture[];
  roofPaints: () => ArrayLike<number>;
};
/** A wave that breaks against a wall or a fence: where, for how long it has, s, and how hard, 0-1. */
export type Slapping = { at: readonly [number, number]; age: number; force: number };
export interface Sight {
  /** Where any of it is to be heard in this frame, too. */
  readonly places?: readonly SoundingPlace[];
  /** What of it runs up the walls of a map that leans (drawings/wall-weather.ts). */
  readonly slapping?: readonly Slapping[];
  /** On to this frame, and what is to be drawn in it. */
  step: (scene: SightScene) => readonly LiveTouch[];
  /** The map is elsewhere or shows another time: nothing of it is left. */
  clear: () => void;
  /** What it is called where the mouse points at it, with so many m to a character. */
  labelAt?: (at: readonly [number, number], wide: number) => string | undefined;
}

export class Sights {
  /** What this frame draws of all of them. */
  touches: readonly LiveTouch[] = [];
  /** The leaves on the ground (storm/carpet.ts). */
  shed: Shed | undefined;

  constructor(private readonly all: readonly Sight[] = []) {}

  get places() {
    return this.all.flatMap(({ places = [] }) => places);
  }
  get slapping() {
    return this.all.flatMap(({ slapping = [] }) => slapping);
  }

  step(scene: SightScene) {
    this.touches = this.all.flatMap((sight) => sight.step(scene));
    this.shed = stepShed(this.shed, scene);
  }
  labelAt(at: readonly [number, number], wide: number) {
    for (const sight of this.all) {
      const label = sight.labelAt?.(at, wide);
      if (label) return label;
    }
  }
  clear() {
    if (this.touches.length) this.touches = [];
    this.shed = undefined;
    for (const sight of this.all) sight.clear();
  }
}
