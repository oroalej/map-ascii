/** A house on fire: what the rest of `fire/` draws, lights and tells of it. */
import type { Meters } from '../life/sky';

export type LngLat = readonly [number, number];

/** A house that could burn: one of the map's, with no name. */
export type House = {
  /** The map's id of it. */
  id: string;
  /** Its middle, [lng, lat], and its outline round that, m east and south, round it once. */
  at: LngLat;
  ring: readonly Meters[];
  /** How much ground it covers, m², and how high it is, m. */
  area: number;
  high: number;
};

/** Where water comes down on it, m east and south of its middle, and where from. */
export type Stream = { from: Meters; to: Meters };

/** A window bursts, or a beam comes down: sparks fly, and it is to be heard. */
export type Break = 'bursts' | 'cracks';

export type Blaze = {
  id: number;
  house: House;
  /** Decides whatever is left to chance about it. */
  seed: number;
  /** Where in the house it began, m east and south of its middle. */
  seat: Meters;
  /** How long it burns by now, s of Life's clock. */
  age: number;
  /** How hard it burns, 0-1, and how wet it is by now, 0-1: that is what steams. Both change slowly. */
  heat: number;
  wet: number;
  /** How much of the roof is gone, 0-1, from the seat outward. It only grows. */
  burnt: number;
  /** What broke in it last, how old it was then, s, and where, m east and south of its middle. */
  broke?: { did: Break; at: number; place: Meters };
  /** Since when it is out, s, if it is; and how far what is left of it has faded, 0-1. */
  out?: number;
  faded: number;
};

/** What a fire shines on: how far, m, and how brightly, 0-1. */
export type FireLight = { at: LngLat; reach: number; strength: number };
