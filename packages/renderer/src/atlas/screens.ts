import { characterMeters, isFar } from '../characters';
import type { Screens, Tune } from '../screens';
import { feelAt } from './answers';
import { characterOf } from './billboards';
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

/** The tune of an ad, and at most `most` of those before it look up. */
const play = (atlas: AtlasState, { at, cue }: Tune, most: number) => {
  atlas.emit('cue', cue);
  feelAt(atlas, at, ['bigscreen'], 22, most);
};

/** Whether they are drawn, where there are any. */
export const screensShow = (atlas: AtlasState) => !isFar(atlas.camera) && stormsHere(atlas);

/** What the screens show now: they are of our own day, and no story is told with them. */
export const stepScreens = (atlas: AtlasState, time: number) => {
  const { all } = atlas.screens;
  if (!all?.any) return;
  const still = atlas.reducedMotion;
  const tunes = all.step(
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
  // Only close by are they seen, and heard.
  if (!tunes.length || !lifeActive(atlas) || isFar(atlas.camera)) return;
  for (const tune of tunes) play(atlas, tune, 1);
};

/** Whether the legend is to name them. */
export const screensSeen = (atlas: AtlasState) =>
  !isFar(atlas.camera) && !!atlas.screens.all?.within(viewBounds(atlas));

/** How far beside a screen a click still counts, m: a character or so, and more under a finger. */
const slack = (atlas: AtlasState, pointerType: string) =>
  (pointerType === 'mouse' ? 1 : 2) * characterMeters(atlas.camera);

/** The place on the ground that a point of the canvas shows, or whatever stands there; none if that is a building or leaves. */
const placeAt = (atlas: AtlasState, point: Point) => {
  const seen = atlas.modules.tiltRead?.at(point);
  if (seen?.built || seen?.leaves) return undefined;
  return groundAt(atlas, seen?.thing ? seen.foot : point);
};

export const screenAt = (atlas: AtlasState, point: Point, pointerType: string) => {
  const { all } = atlas.screens;
  if (!all?.any || isFar(atlas.camera)) return false;
  const place = placeAt(atlas, point);
  return !!place && !!all.at(place, slack(atlas, pointerType), characterOf(atlas));
};

/** The visitor clicked a screen: it goes on to its next ad, and whoever is before it looks up. */
export const pressScreen = (atlas: AtlasState, point: Point, pointerType: string) => {
  if (!screenAt(atlas, point, pointerType)) return false;
  const now = performance.now() / 1000;
  const place = placeAt(atlas, point)!;
  play(
    atlas,
    atlas.screens.all!.press(place, slack(atlas, pointerType), now, characterOf(atlas))!,
    2,
  );
  atlas.drawDirty = true;
  return true;
};
