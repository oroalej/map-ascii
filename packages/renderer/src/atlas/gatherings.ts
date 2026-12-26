import {
  ceremonyOn,
  meetsOn,
  type CityGatherings,
  type GatheringKind,
  type RuntimeVenue,
  type SchoolYard,
} from '@atlas/shared';
import type { Drawing } from '../drawings/frame';
import { CEREMONY } from '../festive/assembly/hours';
import type { Gathering } from '../festive/types';
import type { Venues } from '../gatherings';
import type { LegacyStreetFixture } from '../life/fixtures';
import type { LngLatBounds } from '../life/procession';
import { poleOf } from '../yards';
import { sharedTime } from './day';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { viewBounds } from './view';

/** From this zoom on somebody could tell what a complex or a yard is. */
const NEAR_ZOOM = 14.5;
/** How far a yard and a complex reach from their middle at most, degrees. */
const REACH = { yard: 0.0008, venue: 0.0018 } as const;

/** Its sports complexes, and where its schools line up (gatherings/). */
export class GatheringsState {
  file: CityGatherings | undefined;
  asked = false;
  /** Draws the complexes, once one was near; the same one from then on. */
  draw: Drawing | undefined;
  drawAsked = false;
  /** A flagpole for each yard, among the street's own (street.ts). */
  poles: readonly LegacyStreetFixture[] = [];
  /** What `gatheringNow` found, for as long as it is asked for the same. */
  now: { key: string; bounds: LngLatBounds; is: Gathering | undefined } | undefined;
}

const near = (
  [lng, lat]: readonly [number, number],
  [west, south, east, north]: LngLatBounds,
  by: number,
) => lng > west - by && lng < east + by && lat > south - by && lat < north + by;
const nearVenue = ({ track }: RuntimeVenue, bounds: LngLatBounds) =>
  near(track.center, bounds, REACH.venue);

const loadFile = (atlas: AtlasState) => {
  const { gatherings, options, street } = atlas;
  if (gatherings.asked || atlas.readyMs === null) return;
  gatherings.asked = true;
  options.gatherings!().then(
    (file) => {
      gatherings.file = file;
      gatherings.poles = file.ceremony ? file.yards.map(poleOf) : [];
      // The street's hardware is put together anew, with these.
      street.fixtureInputs = [];
      atlas.cellDirty = true;
      atlas.cellsFor = null;
    },
    // The complex is bare ground, and nobody lines up.
    () => {},
  );
};

/** Asks for all of it once one is close enough to see; and what to draw of the complexes on the still map. */
export const venuesNow = (atlas: AtlasState): Drawing | undefined => {
  const { gatherings, options, camera } = atlas;
  if (!options.gatherings || camera.zoom < NEAR_ZOOM) return undefined;
  loadFile(atlas);
  const { file } = gatherings;
  if (!file) return undefined;
  const bounds = viewBounds(atlas);
  const { year } = atlas.timeline;
  if (!file.venues.some((venue) => nearVenue(venue, bounds) && !(year < (venue.since ?? year))))
    return undefined;
  if (gatherings.drawAsked) return gatherings.draw;
  gatherings.drawAsked = true;
  void import('../gatherings').then(
    ({ Venues }) => {
      const venues: Venues = new Venues(file.venues);
      gatherings.draw = (gl, programs, targets, frame) =>
        venues.draw(gl, programs, targets, frame, atlas.timeline.year, atlas.year.nature.dry);
      atlas.drawDirty = true;
    },
    () => {},
  );
  return undefined;
};

/** Whether one of them is held at this hour, on the day that is shown or because the visitor has picked it. */
const isOn = (
  atlas: AtlasState,
  file: CityGatherings,
  kind: GatheringKind,
  venue?: RuntimeVenue,
): boolean => {
  const { day, life } = atlas;
  const picked = day.season?.gathering === kind && life.season === day.season.id;
  const date = day.folkloreDate.epochDay;
  const at = day.cityMinutes;
  const { calendar, ceremony } = file;
  if (kind === 'flag-ceremony')
    return !!ceremony && at >= ceremony.at - CEREMONY.before && at < ceremony.at + CEREMONY.after && (picked || ceremonyOn(calendar, ceremony, date)); // prettier-ignore
  const { meets } = venue!;
  return at >= meets.hours[0] && at < meets.hours[1] && (picked || meetsOn(calendar, meets, date));
};

/** What the schools in view have on just now, or nothing. */
export const gatheringNow = (atlas: AtlasState): Gathering | undefined => {
  const { gatherings, day, camera } = atlas;
  const { file } = gatherings;
  if (!file || camera.zoom < NEAR_ZOOM || inPast(atlas)) return undefined;
  const bounds = viewBounds(atlas);
  const key = `${Math.floor(day.cityMinutes)}/${day.folkloreDate.epochDay}/${day.season?.id}/${atlas.life.season}/${day.midnight}`;
  // The bounds are the same object for as long as the view stays.
  if (gatherings.now?.key !== key || gatherings.now.bounds !== bounds) {
    const yards: readonly SchoolYard[] = isOn(atlas, file, 'flag-ceremony')
      ? file.yards.filter(({ at }) => near(at, bounds, REACH.yard))
      : [];
    const venue = file.venues.find(
      (one) => nearVenue(one, bounds) && isOn(atlas, file, 'sports-meet', one),
    );
    // By the city's clock, while that runs.
    const from = day.midnight !== undefined && file.ceremony ? day.midnight + file.ceremony.at * 60 : undefined; // prettier-ignore
    const is = yards.length || venue ? { yards, from, venue } : undefined;
    gatherings.now = { key, bounds, is };
  }
  const { is } = gatherings.now;
  if (is?.from !== undefined) is.since = sharedTime(atlas) - is.from;
  return is;
};
