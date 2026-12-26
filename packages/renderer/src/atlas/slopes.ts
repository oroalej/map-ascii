import { SPEECH_ZOOM, type Hills, type MountainRain, type Relief, type Silt } from '@atlas/shared';
import { isFocused } from '../focus';
import { cityTime } from '../life/clock';
import type { MountainClouds } from '../mountain';
import type { MuddyWater } from '../silt';
import { sharedTime } from './day';
import { eventRun } from './events';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { groundAt, viewBounds } from './view';
import type { LngLat } from '../wildlife/scene';
import { showerChanceAt } from './weather';

/** The pack's mountain: its clouds, its rain, and the mud that this brings down the rivers. */
export class SlopesState {
  couldRain = false;

  /** The clouds on the pack's mountain, once its relief has come (mountain/). */
  mountain: MountainClouds | undefined;
  heights: Relief | undefined;
  /** From when on its ridges and ravines may be asked for, ms: never again once they are, unless that failed. */
  hillsFrom = 0;
  /** Those, with the streams in them (river/ravines.ts). */
  hills: Hills | undefined;

  /** The mud that its rain washes into the city's rivers, once those have come (silt/). */
  mud: MuddyWater | undefined;
  rivers: Silt | undefined;
}

/** An event on the river needs it as it always is: until it is over it rains on no mountain. */
const onRiver = (atlas: AtlasState) => eventRun(atlas).route?.kind === 'fluvial';

export const canRainOnMountain = (atlas: AtlasState): boolean =>
  !!atlas.slopes.mountain?.rains &&
  !atlas.reducedMotion &&
  !atlas.timeline.playbill.story &&
  !onRiver(atlas);

/** Lets it rain on the mountain, or stops it, and returns how far the river has risen from it, 0–1. */
export const rainOverMountain = (
  atlas: AtlasState,
  storm: number | undefined,
  told: boolean,
): number => {
  const { slopes } = atlas;
  if (!slopes.mountain) return 0;
  const was = slopes.mountain.pour.now;
  // Like the showers it comes by itself on a live wind, by the real clock, and more often in the
  // wet months; and the more clouds an hour of the day brings, the more often then.
  const chance = (at: Date) =>
    showerChanceAt(atlas, at) * slopes.mountain!.shareAt(cityTime(at, atlas.zone));
  const seconds = sharedTime(atlas);
  const dry = told || !canRainOnMountain(atlas);
  const { now: comes, rise } = slopes.mountain.rain(
    dry
      ? undefined
      : {
          seconds,
          storm,
          seed: atlas.sky.seed,
          chance: atlas.life.wind === 'live' ? chance : undefined,
        },
  );
  if (dry) slopes.mud?.settle();
  // Nothing else may move on the map while it creeps down the rivers.
  else if (slopes.mud?.follow(slopes.mountain.falls, seconds)) atlas.drawDirty = true;
  const can = canRainOnMountain(atlas);
  if (comes !== was || can !== slopes.couldRain) atlas.emit('mountainrainchange', comes ?? null);
  slopes.couldRain = can;
  return rise;
};

/** What people say of that rain: a river that has only begun to sink still stands high to them. */
export const riverTold = (atlas: AtlasState): MountainRain | undefined => {
  const { now, rise } = atlas.slopes.mountain?.pour ?? {};
  return now === 'sinking' && rise! > 0.35 ? 'high' : now;
};

/** Whether a point on the screen is on one of the mountain's clouds, which hides what is below it. */
export const cloudAt = (atlas: AtlasState, point: readonly [number, number]) =>
  !!atlas.slopes.mountain &&
  !atlas.reducedMotion &&
  // The legend's focus hides them.
  !isFocused(atlas.focus) &&
  atlas.slopes.mountain.over(groundAt(atlas, point), atlas.camera, performance.now());

/** Lets it rain on the mountain; false where it can't, or already does. */
export const rainOnMountain = (atlas: AtlasState): boolean => {
  const comes = atlas.slopes.mountain?.pour.now;
  if (!canRainOnMountain(atlas) || (comes && comes !== 'sinking')) return false;
  atlas.slopes.mountain!.ask(sharedTime(atlas));
  atlas.day.lastSun = -Infinity;
  return true;
};

/** A click on one blows it open, and is no click on what it hides. */
export const blowCloud = (atlas: AtlasState, point: readonly [number, number]): boolean => {
  const { slopes } = atlas;
  if (!cloudAt(atlas, point)) return false;
  const [lng, lat] = groundAt(atlas, point);
  const at = performance.now();
  const again = slopes.mountain!.tap([lng, lat], at, atlas.camera);
  const rains =
    (slopes.mountain!.angry(again) && rainOnMountain(atlas)) || slopes.mountain!.pour.dark > 0;
  atlas.answers.touches?.add([slopes.mountain!.puffed([lng, lat], rains)], at);
  atlas.drawDirty = true;
  atlas.emit('interact', { kind: 'cloud', again, rains, lng, lat });
  atlas.emit('click', { featureId: null, feature: null, point: [...point], lngLat: [lng, lat] });
  return true;
};

/** A click on the fog that came down from it clears that. From afar nobody is there to answer in its place. */
export const clearFog = (atlas: AtlasState, ground: LngLat) => {
  const { mountain } = atlas.slopes;
  const now = performance.now();
  if (!mountain || isFocused(atlas.focus) || !mountain.clear(ground, now, atlas.camera)) return;
  if (atlas.camera.zoom >= SPEECH_ZOOM) return;
  atlas.answers.touches?.add([mountain.puffed(ground)], now);
  atlas.emit('interact', { kind: 'cloud', again: 0, rains: false, lng: ground[0], lat: ground[1] });
};

/** How deep in its morning shadow the middle of the view lies, 0–1. */
export const shadeHere = ({ camera, slopes }: AtlasState): number =>
  slopes.mountain?.shaded([camera.lng, camera.lat]) ?? 0;

/** A click on the falls: they say how they do, and open their facts too. */
export const splashFalls = (atlas: AtlasState, at: [number, number]): boolean => {
  const said = !inPast(atlas) && atlas.slopes.mountain?.poured(at, atlas.camera);
  if (!said) return false;
  atlas.answers.touches?.add([said], performance.now());
  atlas.drawDirty = true;
  const { flow } = atlas.slopes.mountain!.fallsIn(viewBounds(atlas), atlas.camera);
  atlas.emit('interact', { kind: 'falls', flow, lng: at[0], lat: at[1] });
  return true;
};

export const loadMountain = (atlas: AtlasState, relief: Relief) => {
  const { slopes } = atlas;
  const config = atlas.options.climate?.mountain;
  if (!config) return;
  void import('../mountain').then(
    (of) => {
      // Another may have come by now, or none.
      if (relief !== slopes.heights) return;
      slopes.mountain = new of.MountainClouds(config, relief);
      slopes.hillsFrom = 0;
      slopes.couldRain = canRainOnMountain(atlas);
      atlas.emit('mountainrainchange', null);
      atlas.day.lastSun = -Infinity;
      atlas.drawDirty = true;
    },
    // Its slopes stay as clear as they were.
    () => {},
  );
};

/** After so long they are asked for again if they didn't come, ms. */
const HILLS_AGAIN = 30_000;

/** Asks for the mountain's ridges and ravines once it is in view and the map stands. */
export const askForHills = (atlas: AtlasState) => {
  const { slopes, options } = atlas;
  const { mountain } = slopes;
  if (!mountain || !options.hills || atlas.readyMs === null) return;
  const now = performance.now();
  if (now < slopes.hillsFrom) return;
  if (!mountain.rises(viewBounds(atlas))) return;
  slopes.hillsFrom = Infinity;
  options.hills().then(
    (hills) => {
      if (mountain !== slopes.mountain) return;
      mountain.setHills(hills);
      slopes.hills = hills;
      atlas.drawDirty = true;
    },
    // Its slopes stay as flat as they were for now.
    () => {
      if (mountain === slopes.mountain) slopes.hillsFrom = performance.now() + HILLS_AGAIN;
    },
  );
};

export const loadMud = (atlas: AtlasState, silt: Silt) => {
  const view = atlas.options.climate?.mountain?.rain?.river.view;
  if (!view) return;
  void import('../silt').then(
    (of) => {
      if (silt !== atlas.slopes.rivers) return;
      atlas.slopes.mud = new of.MuddyWater(silt, [view.lng, view.lat]);
      atlas.day.lastSun = -Infinity;
    },
    // The rivers rise without it.
    () => {},
  );
};
