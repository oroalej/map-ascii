/**
 * What the modules of a parking lot share (SPEC.md §4 "Parking lots"): the bays a tile's lots have and
 * the streets they are reached from, who stands in them, and what a car is doing there.
 */
import type {
  DialogueChoice,
  GreetingPeriods,
  ParkingAttendant,
  RuntimeTerminal,
} from '@atlas/shared';
import type { Activity } from '../config';
import type { Pose } from '../curves';
import type { MotionLimit } from '../motion';
import type { Point, Polygon } from '../occupancy';
import type { Mover, Parked, TileLife, VisibleAgent } from '../simulate';
import type { Crossings } from './crossings';

/** Whose hours a lot keeps: a mall's or a big store's, or anyone's. */
export type LotKind = 'mall' | 'lot';

/** A bay beside an aisle. Places are in tile units, headings unit vectors. */
export type Bay = {
  /** Its middle, and the way the nose of a car points that drove straight in: away from the aisle. */
  readonly x: number;
  readonly y: number;
  readonly hx: number;
  readonly hy: number;
  /** The street it is reached from (a line of the tile), how far along it, and on which side: 1 is
   * right of the line's own direction, -1 left. */
  readonly line: number;
  readonly along: number;
  readonly side: 1 | -1;
  /** From the middle of that street to the middle of the bay, m. */
  readonly off: number;
  /** Which of the tile's lots it is part of. */
  readonly lot: number;
  /** Its own place among the lot's bays, 0-1, from where it is in the world: at a share of `s` those
   * below `s` are taken. */
  readonly share: number;
};

/** A piece of street that serves a lot: bays along it, or the way between them. */
export type Aisle = {
  readonly line: number;
  /** Along the line, tile units, `from` < `to`. */
  readonly from: number;
  readonly to: number;
  /** It passes beside the lot, and is a street like any other: nobody waits on it for a bay. */
  readonly beside?: true;
};

export type Lot = {
  /** The same in every session: from where it is in the world. */
  readonly key: string;
  readonly kind: LotKind;
  /** Its middle, tile units. */
  readonly middle: Point;
  readonly bays: readonly Bay[];
  /** Bays by the seam to the next tile, whose street is that one's there: cars only stand in them. */
  readonly still?: readonly Bay[];
  /** Its outline, then the holes in it, tile units. */
  readonly outline: Polygon;
  /** The streets inside its outline. Only here do cars circle or wait. */
  readonly aisles: readonly Aisle[];
  /** Where those who parked go: the nearest wall of what the lot belongs to, if there is any. */
  readonly door?: Point;
};

/** The parking lots of a tile that cars can come and go at (lots/plan.ts). */
export type LotPlan = { readonly lots: readonly Lot[] };

/** Who stands in a bay. The same object from the moment it stops until it drives off. */
export type LotCar = Parked & { lot: true };

/** What a car on a lot is up to, for whoever draws it, names it or gives it a sound. */
export type LotDeed =
  /** Goes round looking for a bay. */
  | 'seeks'
  /** Stands on the aisle, hazards on, until a bay is free. */
  | 'waits'
  /** Drives into a bay or out of it, nose first. */
  | 'turns'
  /** The same, in reverse. */
  | 'backs'
  /** Doors open and shut: someone gets out or in. */
  | 'doors';

/** What the city has at its lots (city pack `life.parking`). */
export type LotConfig = { readonly attendant?: ParkingAttendant };

/** What the lots ask of the world they are in (LifeWorld). */
export type LotWorld = {
  tiles(): Iterable<TileLife>;
  owns(life: TileLife, p: Point): boolean;
  /** Simulated seconds, which stand still for whoever is looked at, and the clock bubbles go by. */
  clock(owner?: object): number;
  emojiClock(): number;
  /** What is out at this hour, as last drawn. */
  levels(): Activity | undefined;
  /** Whether a vehicle is out at this hour, and among those that are drawn. */
  shown(life: TileLife, m: Mover): boolean;
  /** Whether it may move: nobody has a hand on it. */
  free(life: TileLife, m: Mover): boolean;
  /** Whether the visitor looks at someone, who keeps still for as long. */
  held(owner: object): boolean;
  /** Takes a vehicle off the street for good, out of every list. */
  takeOff(life: TileLife, m: Mover): void;
  /** `from` goes on as `to`, and stays who it is: for whoever looks at it or follows it. */
  handOver(from: object, to: object): void;
  /** Who has which crossing to themselves for a moment. */
  crossings?(): Crossings;
  /** Yards that jeepneys and vans have for themselves. */
  terminals?(): readonly RuntimeTerminal[];
  /** What there is to say, and whether anyone shows what they feel. */
  talk?(): LotTalk;
};

/** What bubbles may show (LifeWorld's own options); without words nobody says anything. */
export type LotTalk = {
  readonly emoji: boolean;
  readonly dialogue?: readonly DialogueChoice[] | undefined;
  readonly periods?: Readonly<GreetingPeriods> | undefined;
};

/** A street vehicle's part of the step (TileLife), kept by its tile's lots. */
export type LotTraffic = {
  /** The lots of the tile, for those who are on foot there (lots/people.ts). */
  readonly plan?: LotPlan;
  /** Slows down who turns in, looks for a bay or waits for one, and who has people ahead. */
  limit(m: Mover, dt: number, brake: number, out: MotionLimit): void;
  /** Whether one stops before a crossing that is nearer than the tile's edge, `room` ahead. */
  waits(m: Mover, room: number): boolean;
};
export type { Mover, Pose, TileLife };

/** Someone of the lots' own, for `visible()`: who they are, and how they look. */
export type LotSight = { readonly owner: object; readonly agent: VisibleAgent };
