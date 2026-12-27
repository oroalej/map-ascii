/** A house on fire: what the rest of `fire/` draws, lights and tells of it. */
import type { Meters } from '../life/sky';

export type LngLat = readonly [number, number];

/** A house that could burn: one of the map's, or a part of a large one. */
export type House = {
  /** The map's id of it. */
  id: string;
  /** Its middle, [lng, lat], and its outline round that, m east and south, round it once. */
  at: LngLat;
  ring: readonly Meters[];
  /** How much ground it covers, m², and how high it is, m. */
  area: number;
  high: number;
  /** Which sides of the outline, by where they begin on it, are no walls: the building goes on there. */
  inner?: ReadonlySet<number>;
};

/** Where water comes down on it, m east and south of its middle, and where from. */
export type Stream = { from: Meters; to: Meters };

/** A window bursts, or a beam comes down: sparks fly, and it is to be heard. */
export type Break = 'bursts' | 'cracks';

export type Blaze = {
  /** That of the fire: the houses that caught it from each other have the same. */
  id: number;
  house: House;
  /** Decides whatever is left to chance about it. */
  seed: number;
  /** Where in the house it began, m east and south of its middle. */
  seat: Meters;
  /** The way the wind blew then, east and south, as long as it fans a fire, 0-1: that side goes first. */
  fanned?: Meters;
  /** How long it burns by now, s of Life's clock. */
  age: number;
  /** How hard it burns, 0-1, and how wet it is by now, 0-1: that is what steams. Both change slowly. */
  heat: number;
  wet: number;
  /** How much of the roof is gone, 0-1, from the seat outward. It only grows. */
  burnt: number;
  /** What broke in it last, how old it was then, s, where, m east and south of its middle, and how many things did before. */
  broke?: { did: Break; at: number; place: Meters; nth: number };
  /** Since when it is out, s, if it is; and how far what is left of it has faded, 0-1. */
  out?: number;
  faded: number;
};

/** What a fire shines on: how far, m, and how brightly, 0-1. */
export type FireLight = { at: LngLat; reach: number; strength: number };
