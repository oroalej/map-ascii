import { type ProcessionRoute, revelsAt } from '@atlas/shared';
import type { Festive } from '../festive';
import type { FestiveClick } from '../festive/types';
import type { FireworkRequest } from '../fireworks-layout';
import type { FolkloreQuad } from '../folklore-pass';
import type { CandleFlare } from '../life/candle-flare';
import type { CarnivalBoosts } from '../life/carnival-boost';
import type { FolklorePacket } from '../life/folklore';
import { EMPTY_FOLKLORE } from '../life/folklore-config';
import { formationPlaces } from '../life/formation-places';
import type { WindNow } from '../life/wind';
import { lifeRaster } from '../passes';
import type { Surroundings } from '../surroundings';
import { cityClock, resolveCurrentSeason } from './day';
import { gatheringNow } from './gatherings';
import { tapMains } from './mains';
import { lifeView } from './people';
import { type AtlasState, lifeActive } from './state';
import { shownFixtures } from './street';
import { inPast } from './timeline';
import { groundAt, viewBounds } from './view';
import { rainIn, storming } from './weather';

/** Processions, parades and feasts: what is under way, and the stage it has. */
export class EventsState {
  // The life layer (life/simulate.ts): agents for the tiles on screen, stepped every drawn frame.
  processions: readonly ProcessionRoute[];
  carnivalBoosts: CarnivalBoosts | undefined;
  candleFlare: CandleFlare | undefined;
  requestedFireworks: FireworkRequest[] | undefined;

  /** The procession last reported (`procession` event), as "id live". */
  processionKey = '';
  folklorePacket: FolklorePacket = EMPTY_FOLKLORE;
  folkloreQuads: FolkloreQuad[] = [];
  folkloreShown = false;

  /** The event last started with `playProcession`, until stopped (its run may still be pending). */
  played: string | undefined;

  /** What today's events and seasons show besides (festive.ts), fetched with the first of them. */
  festive: Festive | undefined;
  festiveAsked = false;

  constructor(atlas: AtlasState) {
    this.processions = atlas.options.processions ?? [];
  }
}

/** The event under way, and which it is. */
export const eventRun = (atlas: AtlasState) => {
  const run = lifeActive(atlas) ? lifeView(atlas)?.procession : undefined;
  return { run, route: run && atlas.events.processions.find((p) => p.id === run.id) };
};

/** For sound. */
export const eventNow = (
  atlas: AtlasState,
): Pick<Surroundings, 'event' | 'replay' | 'formation'> => {
  const { run, route } = eventRun(atlas);
  return {
    event: route?.kind,
    replay: !!route && !run?.live,
    formation: route && run ? formationPlaces(route, run.progress) : [],
  };
};

export const reportProcession = (atlas: AtlasState) => {
  const run = lifeView(atlas)?.procession;
  const key = run ? `${run.id} ${run.live} ${run.time?.day ?? ''}/${run.time?.minute ?? ''}` : '';
  if (key === atlas.events.processionKey) return;
  atlas.events.processionKey = key;
  atlas.emit('procession', run ?? null);
};

export const reportFolklore = (atlas: AtlasState, on: boolean) => {
  if (on === atlas.events.folkloreShown) return;
  atlas.events.folkloreShown = on;
  atlas.emit('folklorechange', on);
};

export const clearFolklore = (atlas: AtlasState) => {
  atlas.events.folklorePacket = EMPTY_FOLKLORE;
  atlas.events.folkloreQuads = [];
  reportFolklore(atlas, false);
};

/** A replay belongs to its season, and shows it: whoever picks another one ends it. */
export const endOtherReplay = (atlas: AtlasState) => {
  const { events } = atlas;
  const run = lifeView(atlas)?.procession;
  const replayed = events.processions.find(
    (p) => p.id === (run && !run.live ? run.id : events.played),
  );
  if (!replayed?.season || replayed.season === resolveCurrentSeason(atlas)?.id) return;
  endReplay(atlas);
};
/** Ends the replay of an event, if one is on. */
export const endReplay = (atlas: AtlasState) => {
  const { events } = atlas,
    run = lifeView(atlas)?.procession;
  if (!events.played && !(run && !run.live)) return;
  events.played = undefined;
  atlas.people.host.stop();
  reportProcession(atlas);
};

const loadFestive = (atlas: AtlasState) => {
  const { events } = atlas;
  if (events.festiveAsked) return;
  events.festiveAsked = true;
  void import('../festive').then(
    (module) => {
      events.festive = new module.Festive(undefined, () => {
        atlas.drawDirty = true;
      });
      atlas.drawDirty = true;
    },
    // Then an event goes on without its crowd, with whom the simulation has in it.
    () => {},
  );
};

/** Tells it of this frame, or that there is nothing to celebrate. */
export const stepFestive = (atlas: AtlasState, wind: WindNow) => {
  const { day, events, people, picture } = atlas;
  const { run, route } = eventRun(atlas);
  const gathering = lifeActive(atlas) ? gatheringNow(atlas) : undefined;
  if (
    !lifeActive(atlas) ||
    inPast(atlas) ||
    atlas.timeline.playbill.story ||
    !(day.season || route || gathering)
  ) {
    events.festive?.update(undefined);
    return;
  }
  loadFestive(atlas);
  events.festive?.update({
    time: people.lifePause.time,
    zoom: atlas.camera.zoom,
    bounds: viewBounds(atlas),
    night: 1 - day.daylight,
    ...cityClock(atlas),
    date: day.folkloreDate.epochDay,
    preview: day.emojiDate.preview,
    wind,
    weather: {
      ...rainIn(atlas),
      storm: storming(atlas),
    },
    season: day.season,
    gathering,
    event: run && route && { route, progress: run.progress, replay: !run.live },
    agents: people.lifeAgents,
    crowd: picture.targets && lifeRaster(picture.targets)?.crowd,
    fixtures: shownFixtures(atlas),
    tiles: people.lifeInputs,
    homes: atlas.street.fireworkSites,
    dark: atlas.mains.isDark,
    parted: atlas.parting.trees?.all,
  });
};

/**
 * How many of a season's fireworks go off by themselves: as many as the hour has, if it is a night
 * with hours, and the weather leaves. The stage draws that night's own (festive/new-year), and then
 * none of these do.
 */
export const shellShare = (atlas: AtlasState) => {
  const revels = atlas.day.season?.revels;
  const left = atlas.events.festive?.fireworks ?? 1;
  if (!revels) return left;
  if (atlas.events.festive?.busy && !atlas.reducedMotion) return 0;
  return left * (atlas.day.emojiDate.preview ? 1 : revelsAt(revels, cityClock(atlas)));
};

/** Whether a click is on something of theirs; then it is told of. */
/** How far off a finger may be, CSS px. */
const FINGER = 12;
const ROUND = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const; // prettier-ignore

/** What of theirs that a click answers again and again is under a point (`Festivity.under`); a finger is not as sure as a mouse. */
export const festiveUnder = (
  atlas: AtlasState,
  [x, y]: readonly [number, number],
  pointerType: string,
) => {
  const { festive } = atlas.events;
  const { touch, tiltRead } = atlas.modules;
  if (!festive || !touch || !lifeActive(atlas) || atlas.camera.zoom < touch.TOUCH_ZOOM) return;
  for (const [dx, dy] of pointerType === 'mouse' ? ROUND.slice(0, 1) : ROUND) {
    const point = [x + FINGER * dx, y + FINGER * dy] as const;
    const seen = tiltRead?.at(point);
    const at = groundAt(atlas, point);
    const under = festive.under(
      groundAt(atlas, seen?.foot ?? point),
      seen && { at, high: seen.high, leaves: seen.leaves },
    );
    if (under !== undefined) return under;
  }
  return undefined;
};

export const tapFestive = (atlas: AtlasState, click: FestiveClick) => {
  const of = atlas.events.festive?.tap(click);
  if (!of) return undefined;
  const [lng, lat] = click.at;
  atlas.drawDirty = true;
  if (of === 'light-off' || of === 'light-fuse' || of === 'light-dark') {
    tapMains(atlas, of, click.at);
    return of;
  }
  atlas.emit('interact', { kind: 'festive', of, lng, lat });
  return of;
};
