/** What the parts of today's events and seasons share (festive.ts): each has a file or folder of its own here. */
import type {
  MeetVenue,
  ProcessionRoute,
  RuntimeClimb,
  RuntimeSeasonConfig,
  RuntimeVenue,
  SchoolYard,
} from '@atlas/shared';
import type { StreetFixture } from '../life/fixtures';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { ThrongPayload } from '../life/throng';
import type { WindNow } from '../life/wind';
import type { FireworkSiteSampler } from '../fireworks-sites';
import type { FeatureInfo } from '../raster/geometry';
import type { Stage } from '../scenes/stage';
import type { Parted as OpenTree } from '../touch/parting';
import type { GroundKind } from '../touch/ground';
import type { AssemblySeen, AssemblySound, AssemblyTap } from './assembly';
import type { FestiveBubble } from './bubbles';
import type { ClimbSeen, ClimbSound, ClimbTap } from './climb';
import type { ChristmasSeen, ChristmasSound, ChristmasTap } from './christmas';
import type { FiestaSeen, FiestaSound, FiestaTap } from './fiesta';
import type { MeetSeen, MeetSound, MeetTap } from './meet';
import type { NewYearSeen, NewYearSound, NewYearTap } from './new-year';
import type { ParadeSeen, ParadeSound, ParadeTap } from './parade';
import type { PracticeSeen, PracticeSound, PracticeTap } from './practice';
import type { RiverSeen, RiverSound, RiverTap } from './river';
import type { StreetSeen, StreetSound, StreetTap } from './street';
import type { UndasSeen, UndasSound, UndasTap } from './undas';
import type { FestiveWeather, WeatherSeen, WeatherSound } from './weather';

export type LngLat = readonly [lng: number, lat: number];

/** What is heard of them (`Surroundings.festive`). */
export type FestiveSoundKind =
  | AssemblySound
  | ChristmasSound
  | ClimbSound
  | FiestaSound
  | MeetSound
  | NewYearSound
  | ParadeSound
  | PracticeSound
  | RiverSound
  | StreetSound
  | UndasSound
  | WeatherSound;
/** What a click on them did (`Interaction`). */
export type FestiveTapKind =
  | AssemblyTap
  | ChristmasTap
  | ClimbTap
  | FiestaTap
  | MeetTap
  | NewYearTap
  | ParadeTap
  | PracticeTap
  | RiverTap
  | StreetTap
  | UndasTap;
/**
 * What a click did to a light of theirs that hangs on the mains (atlas/mains.ts `tapMains`): it went out,
 * it was switched so often that the fuse goes, or it has no power to be switched.
 */
export type MainsTap = 'light-off' | 'light-fuse' | 'light-dark';
/** What the legend lists of them (in-view.ts `Seen`). */
export type FestiveSeen =
  | AssemblySeen
  | ChristmasSeen
  | ClimbSeen
  | FiestaSeen
  | MeetSeen
  | NewYearSeen
  | ParadeSeen
  | PracticeSeen
  | RiverSeen
  | StreetSeen
  | UndasSeen
  | WeatherSeen;

/** Something to hear, and where. */
export type FestiveSound = {
  of: FestiveSoundKind;
  lng: number;
  lat: number;
  /** How much of it there is, 0-1; all of it if not told. */
  level?: number;
  /** It happens once: it is heard once for each `id`, if it is no older than a moment, s. */
  id?: number;
  age?: number;
};

/** The event under way: its route, how far it has got, 0-1, and whether it is a time-lapse. */
export type FestiveEvent = { route: ProcessionRoute; progress: number; replay: boolean };

/** The trail and the camp of those who climb a mountain. */
export type Climb = {
  of: RuntimeClimb;
  /** What the city's clock says while it runs, s past midnight; nothing at an hour that is only shown. */
  clock?: number | undefined;
  /** Whether no tree is over a place in the woods there (life/woods.ts). */
  isOpen: (at: LngLat) => boolean;
};

/** A flag ceremony in school yards, a meet at a sports complex, people who train at an oval: any of them (atlas/gatherings.ts). */
export type Gathering = {
  yards: readonly SchoolYard[];
  /** By the city's clock, in shared seconds, the flag goes up then, `since` so many s; nothing while that stands still. */
  from?: number | undefined;
  since?: number;
  venue?: MeetVenue | undefined;
  /** An oval where people only train, and whether it is a day with classes. */
  practice?: { venue: RuntimeVenue; school: boolean } | undefined;
  climb?: Climb | undefined;
};

export type FestiveFrame = {
  /** Seconds, which run only while Life does. */
  time: number;
  zoom: number;
  bounds: LngLatBounds;
  /** 0 by day, 1 in the dark. */
  night: number;
  /** What the city's clock shows: minutes past midnight, the month 1-12 and the day of it. */
  minutes: number;
  month: number;
  day: number;
  /** The same day, counted from 1970-01-01. */
  date: number;
  /** The visitor picked the season, which is not that of the day. */
  preview: boolean;
  wind: WindNow;
  weather: FestiveWeather;
  season?: RuntimeSeasonConfig | undefined;
  event?: FestiveEvent | undefined;
  /** What the schools in view have on. */
  gathering?: Gathering | undefined;
  /** Whether the picture leans and its people stand up in it (festive/stand). */
  stands?: boolean;
  /** Everybody the simulation has out, an event's people (`event`) among them. */
  agents: readonly VisibleAgent[];
  /** An event's crowd, whom nobody simulates. */
  crowd?: ThrongPayload | undefined;
  /** What stands in the streets, and what the season has hung up and set out. */
  fixtures: readonly StreetFixture[];
  /** The tiles in view, with their streets, places and graves. */
  tiles: readonly LifeTile[];
  /** Homes by where they are (fireworks-sites.ts), in a season with fireworks. */
  homes?: FireworkSiteSampler | undefined;
  /** The trees whose leaves are aside for the mouse (touch/parting.ts), and what hangs in them with those. */
  parted?: readonly OpenTree[] | undefined;
  /** Whether the power is out at a place. */
  dark: (at: LngLat) => boolean;
};

/** A click: where on the ground, and on whom or what. */
export type FestiveClick = {
  at: LngLat;
  /** Somebody of the simulation. */
  agent?: VisibleAgent | undefined;
  /** Somebody of an event's crowd. */
  crowd?: boolean;
  /** On a map that leans: the ground at the point itself, how high up counts what is seen there (tilt.ts `raisedOf`), and whether that is leaves. */
  seen?: { at: LngLat; high: number; leaves: boolean } | undefined;
  /** It is on something that stands up in a picture that leans: `at` is where its foot is. */
  stands?: boolean;
  /** A season's candle or carnival ride, which the simulation answers too. */
  placed?: 'candle' | 'carnival' | undefined;
  /** What is there, once nobody is. */
  ground?: GroundKind | undefined;
  /** It is on a streetlight too, which goes on or off if nothing of theirs answers. */
  lamp?: boolean;
  feature?: FeatureInfo | null | undefined;
  /** When it was, by the clicks' own clock, ms. */
  clicked?: number;
};

/** Where wisps of cloud part (`Festivity.parts`), and how far round it, m; the way there from the one before it is open too where it is `joined`. */
export type Parted = { at: LngLat; reach: number; joined?: boolean };

/** One part of the city's events and seasons, with whatever it keeps between frames. */
export interface Festivity {
  /** Its people and things stand up on a map that leans (festive/stand). */
  stands?: true;
  /** It hangs the season's bunting and turns its rides, so the map's own drawings of them stay away. */
  decks?: true;
  /** Whether it is on, and near enough to see any of it; asked each frame, before `draw`. */
  on(frame: FestiveFrame): boolean;
  /** Puts its characters and light on the stage, about `FESTIVE.rate` times a second. */
  draw(stage: Stage, frame: FestiveFrame): void;
  /** `draws` is asked of everybody, not only of an event's own people. */
  anyone?: true;
  /** Whether it draws somebody of the simulation itself, whom the map leaves out then. */
  draws?(agent: VisibleAgent, frame: FestiveFrame): boolean;
  /** Whether it draws this one of the streets' and the season's fixtures itself, so the map doesn't. */
  hangs?(fixture: StreetFixture): boolean;
  /** Whether it only fills what the others leave free, as a crowd does: a click is for it last then. */
  fills?: boolean;
  /** Answers a click, if it is on something of its own. */
  tap?(click: FestiveClick, frame: FestiveFrame): FestiveTapKind | MainsTap | undefined;
  /** What of its own that a click answers again and again is there: a light that it switches by its number, anything else by name. */
  under?(at: LngLat): number | string | undefined;
  /** What of it is to be heard now. */
  sounds?(frame: FestiveFrame): readonly FestiveSound[];
  /** What its people say or feel just now, the newest first; a few seconds each (bubbles.ts). */
  bubbles?(frame: FestiveFrame): readonly FestiveBubble[];
  /** What of it is on the screen, for the legend. */
  seen?(frame: FestiveFrame): readonly FestiveSeen[];
  /** Where wisps of cloud part for its people and lights as last drawn, or they were lost among them. */
  parts?(): readonly Parted[];
  /** Forgets what goes on: Life was switched off, or another time or event has begun. */
  clear?(): void;
}
