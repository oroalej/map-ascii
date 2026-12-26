/**
 * Streets that are a market (SPEC.md §4 "The market street"): what is over their stalls, which no
 * two vendors have alike, and how slowly the traffic pushes through them when they are full. Who
 * shops there: crowds/market.ts.
 */
import type { StallRow, Stroll, WorldSide } from '@atlas/shared';
import { lerp } from '../math';
import type { Mover, Stall } from './tile/actors';
import type { TileLife } from './tile/tile-life';
import { isUrgent } from './emergency';

export const MARKET_STREET = {
  /** From one stall to the next: at least and at most so much of the usual. */
  apart: [0.72, 1.32],
  /** Two stalls are no nearer than this, of the usual; and some stand so much farther back, m. */
  least: 0.62,
  back: 0.8,
  /** So far from a junction there is none, m: whoever turns there swings out over the curb. */
  corner: 2.5,
  /** Where a wall is in the way it is nearer to the curb, m from its middle, if it fits there. */
  close: 0.55,
  /** How many of them have a big umbrella, and how many a sheet; the others only their awning. */
  umbrellas: 0.45,
  sheets: 0.36,
  /** How far along the street from its stall's middle one is put up, m. */
  askew: 0.7,
  /** How fast they drive through the crowd at its fullest, and from how full on, m/s and 0-1. */
  pace: { full: 1.9, thin: 6, from: 0.12 },
} as const;

/** What a vendor has up over the stall and themselves. */
export type StallCover = {
  form: 'umbrella' | 'sheet';
  /** Which colors, how large, and in what pattern, 0-1 each. */
  tone: number;
  size: number;
  weave: number;
  /** How far along the street it is from the stall's middle, m. */
  along: number;
};

/** The cloth of the umbrellas, every other panel of two colors; and the sheets, and their stripes. */
export const UMBRELLAS = [
  [0xff3b3b, 0xffe04a],
  [0x2f8dff, 0xf4f4f4],
  [0x35d07a, 0xffe04a],
  [0xff5fae, 0xf4f4f4],
  [0xffb52e, 0xff3b3b],
  [0x9a6bff, 0x6fe3ff],
  [0xf4f4f4, 0xff3b3b],
  [0x22c7c7, 0xffb52e],
] as const;
export const SHEETS = [
  [0x3f8cff, 0x9cc4ff],
  [0xff8a3c, 0xffc08a],
  [0x3fc46a, 0xf4f4f4],
  [0xff4f4f, 0xf4f4f4],
  [0xd8d2c0, 0x9c947f],
  [0xf2c53d, 0xfff0b0],
  [0xc76bff, 0xf0c8ff],
] as const;

export function coverOf(rng: () => number): StallCover | undefined {
  const { umbrellas, sheets, askew } = MARKET_STREET;
  const which = rng(),
    [tone, size, weave, along] = [rng(), rng(), rng(), (2 * rng() - 1) * askew];
  if (which >= umbrellas + sheets) return;
  return { form: which < umbrellas ? 'umbrella' : 'sheet', tone, size, weave, along };
}

/**
 * Moves a stall of a market nearer to its street, step by step, until it fits there: with its vendor
 * behind it, or where a wall leaves no room for that, beside it.
 */
export function closeIn(stall: Stall, fits: () => boolean): boolean {
  const { room = 0, side, hx, hy, x, y } = stall;
  if (!room) return false;
  for (const tucked of [false, true])
    for (const by of [0.4, 0.75, 1]) {
      stall.x = x + hy * side * room * by;
      stall.y = y - hx * side * room * by;
      stall.tucked = tucked;
      if (!fits()) continue;
      stall.room = room * (1 - by);
      return true;
    }
  Object.assign(stall, { x, y, tucked: false });
  return false;
}

/** Where whoever sells at a stall stands: so far along the street from its middle and to its right, m. */
export const vendorAt = ({ tucked, side }: Pick<Stall, 'tucked' | 'side'>) =>
  tucked ? ([-1.5, 0] as const) : ([0, side * 1.3] as const);

/** The shoppers of one row of stalls, and how full its streets are just now, 0-1. */
export type MarketRow = { readonly row: StallRow; full: number };

/** How those walk who are out for the evening on the street of a row, if it is one of those. */
export const strollOf = ({ shoppers }: StallRow): Stroll | undefined =>
  shoppers && ('evening' in shoppers ? { pace_mps: shoppers.pace } : shoppers.stroll);

const WAYS = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] } as const;
/** On which side of somebody who goes that way a side of the world is: 1 is their right, -1 their left. */
export const sideOf = (to: WorldSide, { hx, hy }: { hx: number; hy: number }): 1 | -1 =>
  WAYS[to][1] * hx - WAYS[to][0] * hy >= 0 ? 1 : -1;

/** How fast somebody drives where they are, tile units/s, of the `pace` they would. */
export function marketPace(life: TileLife, m: Mover, pace: number): number {
  const row = life.marketLines.get(m.line),
    full = row?.full ?? 0;
  const { full: slowest, thin, from } = MARKET_STREET.pace;
  if (!row || full < from || isUrgent(m)) return pace;
  // The crowd of an evening keeps to the edges, and leaves more of the street.
  const slow = strollOf(row.row)?.pace_mps ?? slowest;
  return Math.min(pace, lerp(thin, slow, full) * life.perMeter);
}
