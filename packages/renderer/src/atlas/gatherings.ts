import {
  ceremonyOn,
  holdsMeets,
  meetsOn,
  schoolDay,
  type CityGatherings,
  type MeetVenue,
  type RuntimeVenue,
  type SchoolYard,
} from '@atlas/shared';
import type { Drawing } from '../drawings/frame';
import { CEREMONY } from '../festive/assembly/hours';
import { isPracticed } from '../festive/practice/hours';
import type { Climb, Gathering, LngLat } from '../festive/types';
import type { Venues } from '../gatherings';
import type { LegacyStreetFixture } from '../life/fixtures';
import type { LngLatBounds } from '../life/procession';
import { skyMeters } from '../life/sky';
import { woodsStand } from '../life/woods';
import { poleOf } from '../yards';
import { sharedTime } from './day';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { viewBounds } from './view';

/** From this zoom on somebody could tell what a complex or a yard is. */
const NEAR_ZOOM = 14.5;
/** How far a yard, a complex, and a trail with its camp reach from their middle at most, degrees. */
const REACH = { yard: 0.0008, venue: 0.0018, climb: 0.0006 } as const;
/** Where so small a share of a wood's trees stands, none is over anybody. */
const OPEN = 0.02;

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

/** Whether a venue is on the map of the year that is shown: one of which nobody says since when is part of today's map. */
const isBuilt = (atlas: AtlasState, { since }: RuntimeVenue) =>
  since === undefined ? !inPast(atlas) : atlas.timeline.year >= since;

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
  if (!file.venues.some((venue) => nearVenue(venue, bounds) && isBuilt(atlas, venue)))
    return undefined;
  if (gatherings.drawAsked) return gatherings.draw;
  gatherings.drawAsked = true;
  void import('../gatherings').then(
    ({ Venues }) => {
      const venues: Venues = new Venues(file.venues);
      gatherings.draw = (gl, programs, targets, frame) =>
        venues.draw(
          gl,
          programs,
          targets,
          frame,
          (venue) => isBuilt(atlas, venue),
          atlas.year.nature.dry,
        );
      atlas.drawDirty = true;
    },
    () => {},
  );
  return undefined;
};

/** The day that is shown, and which of these the visitor has picked for it, whatever day it is. */
const dayOf = ({ day, life }: AtlasState) => ({
  date: day.folkloreDate.epochDay,
  at: day.cityMinutes,
  picked: life.season === day.season?.id ? day.season?.gathering : undefined,
});
/** Whether schools have classes on the day that is shown; nothing until the city's calendar is here. */
export const classesNow = (atlas: AtlasState): boolean | undefined => {
  const { file } = atlas.gatherings;
  if (!file) return undefined;
  const { date, picked } = dayOf(atlas);
  return !!picked || schoolDay(file.calendar, date);
};
const ceremonyNow = (atlas: AtlasState, { calendar, ceremony }: CityGatherings) => {
  const { date, at, picked } = dayOf(atlas);
  return !!ceremony && at >= ceremony.at - CEREMONY.before && at < ceremony.at + CEREMONY.after && (picked === 'flag-ceremony' || ceremonyOn(calendar, ceremony, date)); // prettier-ignore
};
const meetNow = (atlas: AtlasState, { calendar }: CityGatherings, { meets }: MeetVenue) => {
  const { date, at, picked } = dayOf(atlas);
  return at >= meets.hours[0] && at < meets.hours[1] && (picked === 'sports-meet' || meetsOn(calendar, meets, date)); // prettier-ignore
};
/** Who trains at an oval; whoever has picked a school's day has one with classes. */
const practiceNow = (atlas: AtlasState, venue: RuntimeVenue): Gathering['practice'] => {
  const school = !!classesNow(atlas);
  return isPracticed(venue.practice, dayOf(atlas).at, school) ? { venue, school } : undefined;
};

/** Those who climb the mountain, once any of their trail is in view: where they are is for them to say (festive/climb.ts). */
const climbNow = (atlas: AtlasState, bounds: LngLatBounds): Climb | undefined => {
  const of = atlas.gatherings.file?.climb;
  if (!of) return undefined;
  const { trail, camp } = of;
  const [west, south, east, north] = bounds;
  // Its points lie far apart: what counts is the way from one to the next.
  const passes = ([lng, lat]: LngLat, [toLng, toLat]: LngLat) =>
    Math.max(lng, toLng) > west - REACH.climb &&
    Math.min(lng, toLng) < east + REACH.climb &&
    Math.max(lat, toLat) > south - REACH.climb &&
    Math.min(lat, toLat) < north + REACH.climb;
  if (!passes(camp, camp) && !trail.some((at, i) => i > 0 && passes(trail[i - 1]!, at)))
    return undefined;
  return { of, isOpen: (at) => woodsStand(skyMeters(atlas.sky, at)) < OPEN };
};

/** What the schools and the mountain's trail in view have on just now, or nothing. */
export const gatheringNow = (atlas: AtlasState): Gathering | undefined => {
  const { gatherings, day, camera } = atlas;
  const { file } = gatherings;
  if (!file || camera.zoom < NEAR_ZOOM || inPast(atlas)) return undefined;
  const bounds = viewBounds(atlas);
  const key = `${Math.floor(day.cityMinutes)}/${day.folkloreDate.epochDay}/${day.season?.id}/${atlas.life.season}/${day.midnight}`;
  // The bounds are the same object for as long as the view stays.
  if (gatherings.now?.key !== key || gatherings.now.bounds !== bounds) {
    const yards: readonly SchoolYard[] = ceremonyNow(atlas, file)
      ? file.yards.filter(({ at }) => near(at, bounds, REACH.yard))
      : [];
    let venue: MeetVenue | undefined;
    let practice: Gathering['practice'];
    // Of two ovals the one nearer to the middle of the view.
    let nearest = Infinity;
    for (const one of file.venues) {
      if (!nearVenue(one, bounds)) continue;
      // Whoever trains there on other days watches the meet.
      if (holdsMeets(one) && meetNow(atlas, file, one)) venue ??= one;
      else {
        const [lng, lat] = one.track.center;
        const far = Math.hypot(2 * lng - bounds[0] - bounds[2], 2 * lat - bounds[1] - bounds[3]);
        const trains = far < nearest && practiceNow(atlas, one);
        if (trains) [practice, nearest] = [trains, far];
      }
    }
    // By the city's clock, while that runs.
    const from = day.midnight !== undefined && file.ceremony ? day.midnight + file.ceremony.at * 60 : undefined; // prettier-ignore
    const climb = climbNow(atlas, bounds);
    const is =
      yards.length || venue || practice || climb
        ? { yards, from, venue, practice, climb }
        : undefined;
    gatherings.now = { key, bounds, is };
  }
  const { is } = gatherings.now;
  if (is?.from !== undefined) is.since = sharedTime(atlas) - is.from;
  if (is?.climb) is.climb.clock = day.midnight && sharedTime(atlas) - day.midnight;
  return is;
};
