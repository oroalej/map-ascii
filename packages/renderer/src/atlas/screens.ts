import { characterMeters, isFar } from '../characters';
import type { Screens } from '../screens';
import { feelAt } from './answers';
import { type AtlasState, lifeActive } from './state';
import { stormsHere } from './storm';
import { groundAt, viewBounds } from './view';

type Point = readonly [number, number];

/** The LED screens, and the colored light by night (screens/). */
export class ScreensState {
  /** They come with the drawings; without them the streets have the light of their lamps alone. */
  all: Screens | undefined;
}

export const loadScreens = (atlas: AtlasState) =>
  void import('../screens').then(
    (of) => {
      atlas.screens.all = new of.Screens(atlas.options.screens ?? []);
      atlas.drawDirty = true;
    },
    // The streets have the light of their lamps alone.
    () => {},
  );

/** What the screens show now: they are of our own day, and no story is told with them. */
export const stepScreens = (atlas: AtlasState, time: number) => {
  const { all } = atlas.screens;
  if (!all?.any) return;
  const still = atlas.reducedMotion;
  const cues = all.step(
    stormsHere(atlas)
      ? {
          time: still ? 0 : time,
          minutes: atlas.day.cityMinutes,
          still,
          unpowered: atlas.mains.isDark,
          view: viewBounds(atlas),
        }
      : undefined,
  );
  if (lifeActive(atlas)) for (const cue of cues) atlas.emit('cue', cue);
};

/** Whether the legend is to name them. */
export const screensSeen = (atlas: AtlasState) =>
  !isFar(atlas.camera) && !!atlas.screens.all?.within(viewBounds(atlas));

/** How far beside a screen a click still counts, m: a character or so, and more under a finger. */
const slack = (atlas: AtlasState, pointerType: string) =>
  (pointerType === 'mouse' ? 1 : 2) * characterMeters(atlas.camera);

export const screenAt = (atlas: AtlasState, point: Point, pointerType: string) =>
  !!atlas.screens.all?.any &&
  !isFar(atlas.camera) &&
  !!atlas.screens.all.at(groundAt(atlas, point), slack(atlas, pointerType));

/** The visitor clicked a screen: it goes on to its next ad, and whoever is before it looks up. */
export const pressScreen = (atlas: AtlasState, point: Point, pointerType: string) => {
  if (!screenAt(atlas, point, pointerType)) return false;
  const now = performance.now() / 1000;
  const { at, cue } = atlas.screens.all!.press(groundAt(atlas, point), slack(atlas, pointerType), now)!; // prettier-ignore
  atlas.drawDirty = true;
  atlas.emit('cue', cue);
  feelAt(atlas, at, ['bigscreen'], 22, 2);
  return true;
};
