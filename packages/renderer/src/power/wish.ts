/**
 * Where a brownout begins that is asked for from the menu, and not by a hold on a light (`Atlas.startBrownout`):
 * at the traffic light nearest to the middle of the view, where its junction can be seen to jam.
 */
import type { CameraState } from '@atlas/shared';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import type { LngLatBounds } from '../life/procession';
import { junctionsOf, mainsAt, metersFrom, nearestTo, type Mains } from './junction';
import type { LampFixture } from './lamps';

type LngLat = readonly [number, number];

const WISH = {
  /** How near the camera goes, and from how far out a junction is still well to be seen. */
  zoom: 18.8,
  least: 17.5,
  /** How much of the way from the middle of the view to its edge one may be off without a flight: the menu may cover the rest. */
  well: 0.35,
  /** How long the map there may take to load, ms. */
  waits: 6000,
  /** Without a traffic light the power goes at a streetlight this near, m. */
  lamp: 110,
} as const;

/** What was asked for, and where the camera went for it. */
export type Wish = {
  there?: {
    at: LngLat;
    /** Whether a traffic light is known to stand there. */
    light: boolean;
    /** Until when it waits for the streets there. */
    until?: number;
  };
};
/** What the map is like now. Nobody asks while it flies. */
export type WishScene = {
  now: number;
  camera: CameraState;
  bounds: LngLatBounds;
  fixtures: readonly StreetFixture[];
  /** Where the city says that its traffic lights stand, loaded or not. */
  placed: readonly LngLat[];
  fly: (to: CameraState) => void;
};

/** How far a place is from the middle of the view, 1 at its edge. */
const offMiddle = ([west, south, east, north]: LngLatBounds, [lng, lat]: LngLat) =>
  Math.max(
    Math.abs((2 * (lng - west)) / (east - west) - 1),
    Math.abs((2 * (lat - south)) / (north - south) - 1),
  );

/** The block at the nearest streetlight, or right there. */
function blockAt(at: LngLat, fixtures: readonly StreetFixture[], sure: boolean): Mains | undefined {
  const lamps = fixtures.filter(
    (fixture): fixture is LampFixture =>
      fixture.kind === 'streetlight' && fixture.state !== LampState.dead,
  );
  const lamp = nearestTo(at, lamps, ({ base }) => base);
  if (lamp && metersFrom(at)(lamp.base) <= WISH.lamp) return lamp;
  const [lng, lat] = at;
  return sure ? { base: [lng, lat], roadCenter: [lng, lat] } : undefined;
}

/**
 * What it takes the power by: undefined for as long as it is not there yet, and null once the visitor
 * has gone elsewhere instead.
 */
export function beginsAt(wish: Wish, scene: WishScene): Mains | null | undefined {
  const { now, camera, bounds, fixtures, placed, fly } = scene;
  const { there } = wish;
  const from: LngLat = there?.at ?? [camera.lng, camera.lat];
  const near = camera.zoom >= WISH.least;
  const junctions = junctionsOf(fixtures);
  const shown = junctions.filter(
    ({ middle }) => near && offMiddle(bounds, middle) <= (there ? 1 : WISH.well),
  );
  const junction = nearestTo(from, shown, ({ middle }) => middle);
  if (junction) return mainsAt(junction, from);

  if (!there) {
    const lights = [...junctions.map(({ middle }) => middle), ...placed];
    const light = nearestTo(from, lights, (at) => at);
    if (!light && near) return blockAt(from, fixtures, true);
    const at = light ?? from;
    wish.there = { at, light: !!light };
    fly({ lng: at[0], lat: at[1], zoom: WISH.zoom });
    return undefined;
  }
  if (!near || offMiddle(bounds, there.at) > 1) return null;
  there.until ??= now + WISH.waits;
  const late = now >= there.until;
  return there.light && !late ? undefined : blockAt(there.at, fixtures, late);
}
