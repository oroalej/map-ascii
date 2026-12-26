import { type CityHistory, stopFor } from '@atlas/shared';
import { YEAR_MORPH_MS } from '../morph';
import { Playbill } from '../playbill';
import type * as ScenesModule from '../scenes';
import { reportProcession } from './events';
import { dropHold } from './holds';
import { beginMorph } from './picture';
import { clearHover, clearLifePointer } from './pointer';
import type { AtlasState } from './state';
import { updateSun } from './sun';
import { endRide } from './travel';

/** The year on the map, and the stories that play in it. */
export class TimelineState {
  history: CityHistory | null = null;
  year: number;

  /** The stop of the timeline on screen, by its year; undefined is today. */
  era: number | undefined;

  /** The stop to show as soon as its tiles have loaded. */
  nextEra: { era: number | undefined; animate: boolean } | undefined;
  readonly playbill = new Playbill();

  /** What draws the scenes (scenes.ts), fetched with the first one. */
  scenes: typeof ScenesModule | undefined;

  constructor(atlas: AtlasState) {
    this.year = atlas.options.year;
  }
}

/** Whether the map shows a time before the present-day map: nothing modern belongs on it. */
export const inPast = (atlas: AtlasState) => {
  const { timeline } = atlas;
  return (
    timeline.era !== undefined && !!timeline.history && timeline.era < timeline.history.mapFrom
  );
};

export const loadScenes = (atlas: AtlasState) => {
  const { timeline } = atlas;
  if (timeline.scenes || timeline.playbill.empty) return;
  // Offline or a stale deploy: the story goes without its scene, and the year without its people.
  import('../scenes').then(
    (module) => {
      timeline.scenes = module;
      atlas.drawDirty = true;
    },
    () => {},
  );
};

/** The scene at this frame, once it can be drawn: only then its time runs, and only in view. */
export const sceneNow = (atlas: AtlasState, now: number) => {
  const { timeline, picture } = atlas;
  return timeline.scenes &&
    atlas.modules.drawings &&
    picture.programs &&
    !timeline.playbill.empty &&
    timeline.scenes.sceneReady(atlas.gl, picture.programs)
    ? timeline.playbill.frame(now, atlas.reducedMotion)
    : undefined;
};

/** The everyday life of the year on screen, unless Life is off. */
export const settleEveryday = (atlas: AtlasState) => {
  const { timeline } = atlas;
  const stop =
    atlas.life.enabled &&
    inPast(atlas) &&
    timeline.history?.stops.find((s) => s.year === timeline.era);
  if (!timeline.playbill.live(stop ? stop.life : undefined)) return;
  atlas.drawDirty = true;
  loadScenes(atlas);
};

/** Ask for the stop of the timeline that `year` falls on. */
export const chooseEra = (atlas: AtlasState, animate: boolean) => {
  const { timeline } = atlas;
  if (!timeline.history) return;
  const stop = stopFor(timeline.history.stops, timeline.year);
  const next = stop === timeline.history.stops.at(-1) ? undefined : stop?.year;
  if (timeline.nextEra ? next === timeline.nextEra.era : next === timeline.era) return;
  timeline.nextEra = next === timeline.era ? undefined : { era: next, animate };
  atlas.emit('yearchange', { year: timeline.year, ready: !timeline.nextEra });
};

/** Its tiles are here: draw them from this frame on. */
export const showEra = (
  atlas: AtlasState,
  now: number,
  next: NonNullable<typeof atlas.timeline.nextEra>,
) => {
  const { timeline, mains, people, bubbles, answers, fire } = atlas;
  if (next.animate) beginMorph(atlas, now, YEAR_MORPH_MS);
  const wasPast = inPast(atlas);
  timeline.nextEra = undefined;
  timeline.era = next.era;
  atlas.tileCache.setEra(timeline.era);
  endRide(atlas);
  dropHold(atlas);
  mains.power?.end();
  clearHover(atlas);
  clearLifePointer(atlas);
  if (inPast(atlas) !== wasPast) {
    // The season, its events, the emergency crews and what people talk about are of today.
    people.host.setEmergency(inPast(atlas) ? undefined : people.emergency);
    atlas.events.played = undefined;
    people.host.stop();
    reportProcession(atlas);
    bubbles.speech.clear();
    bubbles.emoji.clear();
    atlas.day.lastSun = -Infinity;
    updateSun(atlas, now);
  }
  settleEveryday(atlas);
  people.lifeAgents = [];
  atlas.holds.hand?.clear();
  mains.outageCrowd = undefined;
  answers.touches?.clear();
  answers.gusts?.clear();
  atlas.wild.wildlife?.clear();
  atlas.wild.grounds.clear();
  atlas.storm.sights?.clear();
  fire.fires?.clear();
  fire.fireSight?.clear();
  answers.clouds?.clear();
  answers.fireflies?.clear();
  answers.chickens?.clear();
  atlas.cellDirty = true;
  atlas.cellsFor = null;
  atlas.drawDirty = true;
  atlas.emit('yearchange', { year: timeline.year, ready: true });
};
