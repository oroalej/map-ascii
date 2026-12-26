/**
 * Where a city's schools gather, and when (`<city>.gatherings.json`, DATA.md): the flag ceremony in
 * each school's yard, and the days on which athletes meet at its sports complex, all by the school
 * calendar; and the camp of those who climb its mountain. Zod-free: the browser reads the file.
 */
import type { SchoolCalendar } from './school-year';
import type { NthWeekday } from './seasons';
import type { LocalizedText, Source } from './schemas';

/** What a season may stand for besides its decorations: whoever picks it sees this under way. */
export const GATHERINGS = ['flag-ceremony', 'sports-meet'] as const;
export type GatheringKind = (typeof GATHERINGS)[number];

/** An oval with straight sides, by its outer edge; `bearing` is the way its straights run, 0 north. */
export type VenueTrack = {
  center: [lng: number, lat: number];
  bearing: number;
  length_m: number;
  width_m: number;
  lanes: number;
  lane_m: number;
  /** What one runs on, if not red rubber round a mown field: a school's own ground stays as it is within these. */
  surface?: TrackSurface;
};
export const TRACK_SURFACES = ['dirt', 'concrete'] as const;
export type TrackSurface = (typeof TRACK_SURFACES)[number];
type Hours = [from: number, to: number];
/** What goes on at an oval on a day without a meet, each between these minutes of the day. */
export type VenuePractice = {
  /** People of the neighborhood, every day. */
  joggers?: Hours;
  /** Lessons in physical education, on school days. */
  classes?: Hours;
  /** A game of football, every day. */
  games?: Hours;
};
/** A block of tiers beside it, as long as it is along the straights and `depth_m` deep. */
export type VenueStand = {
  center: [lng: number, lat: number];
  length_m: number;
  depth_m: number;
  height_m: number;
};
export type VenueConfig = {
  id: string;
  title: LocalizedText;
  /** The building that the stand is drawn on, if it is to be drawn as one. */
  stand?: VenueStand;
  track: VenueTrack;
  /** The playing field within it. */
  field: { center: [lng: number, lat: number]; length_m: number; width_m: number };
  /** When it has a meet, before its stand: from each of these days on, for so many days, between these minutes of the day. */
  meets?: { starts: NthWeekday[]; days: number; hours: Hours };
  practice?: VenuePractice;
  /** Built, or last known to be, since: nothing of it shows in a year before. */
  since?: number;
  sources: Source[];
};
export type CeremonyConfig = {
  /** 0 is Sunday. */
  weekday: number;
  /** When the flag goes up, in minutes past the city's midnight. */
  at: number;
  flag: 'PH';
  /** Schools that OSM has as something else, such as the university they are part of, and about where their yard is. */
  also?: { school: string; near: [lng: number, lat: number] }[];
  /** What pupils wear where it is known, as #rrggbb; the others are in white shirts. */
  uniforms?: { school: string; shirt: string; legs: string }[];
  sources: Source[];
};
/** Hikers who sleep at a camp on a mountain's trail and go on to its top in the dark, a party a night. */
export type ClimbConfig = {
  title: LocalizedText;
  /** The mapped way that they walk, `osm:way/<id>`. */
  trail: string;
  /** Where on it they pitch their tents. */
  camp: [lng: number, lat: number];
  /** A party has so many groups at most, and a group so many hikers with a guide before them. */
  groups: number;
  each: number;
  /**
   * When they are on their way, between these minutes of the day: up to the camp, and on the next day
   * to the top, back to the camp, and down again.
   */
  hours: { up: Hours; climb: Hours; back: Hours; down: Hours };
  sources: Source[];
};
/** The city pack's `gatherings`. */
export type GatheringsConfig = {
  calendar: SchoolCalendar & { sources: Source[] };
  ceremony?: CeremonyConfig;
  venues?: VenueConfig[];
  climb?: ClimbConfig;
};

export type RuntimeVenue = Omit<VenueConfig, 'sources' | 'title'>;
/** One with a stand full of people on some days. */
export type MeetVenue = RuntimeVenue & Required<Pick<RuntimeVenue, 'stand' | 'meets'>>;
export const holdsMeets = (venue: RuntimeVenue): venue is MeetVenue =>
  !!venue.stand && !!venue.meets;
/** Open ground at a school where its pupils can line up: a rectangle whose sides run north and east. */
export type SchoolYard = {
  school: string;
  at: [lng: number, lat: number];
  /** How far it goes east and how far south, m. */
  size: [east: number, south: number];
  /** Which way pupils look to see the flag: 0 north, 1 east, 2 south, 3 west. */
  faces: 0 | 1 | 2 | 3;
  /** Where its flagpole is, in the open rather than under a tree, m east and south of the middle. */
  pole: [east: number, south: number];
  /** Where the buildings that they go into are nearest, m east and south of the middle. */
  doors: [east: number, south: number][];
  /** The color of its pupils' shirts and of what they wear below, if not white over blue or red. */
  wears?: [shirt: number, legs: number];
};
/** The trail as a line, from its foot to the top. */
export type RuntimeClimb = Omit<ClimbConfig, 'sources' | 'title' | 'trail'> & {
  trail: [lng: number, lat: number][];
};
export type CityGatherings = {
  version: 1;
  calendar: SchoolCalendar;
  ceremony?: Omit<CeremonyConfig, 'sources' | 'also' | 'uniforms'>;
  climb?: RuntimeClimb;
  venues: RuntimeVenue[];
  yards: SchoolYard[];
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
/** Whether a file is one of these: the pipeline has checked the rest (schemas.ts). */
export const isGatheringsShape = (v: unknown): v is CityGatherings =>
  isRecord(v) &&
  v.version === 1 &&
  isRecord(v.calendar) &&
  Array.isArray(v.calendar.terms) &&
  Array.isArray(v.calendar.holidays) &&
  (v.climb === undefined || (isRecord(v.climb) && Array.isArray(v.climb.trail))) &&
  Array.isArray(v.venues) &&
  Array.isArray(v.yards) &&
  v.yards.every((yard) => isRecord(yard) && Array.isArray(yard.at) && Array.isArray(yard.pole) && Array.isArray(yard.doors)); // prettier-ignore
