/**
 * Sizes and places that the drawings of more than one kind of agent go by.
 */
import { CellBit } from '../../life/config';

/**
 * Up to which of the `SIZES` blinkers show beside a vehicle, and its smoke behind it; and up to
 * which it has them at its rear too, and tail lamps where its drawing has none.
 */
export const LAMPED = 3,
  TAILED = 2;

/**
 * Water off a wheel, as it leaves it and as it falls, s and m/s; and how many a second. That is all there
 * is of it where a screen goes without the tails (spray.ts).
 */
export const SPRAY = {
  drops: [':', "'", '.'],
  color: 0xa9c0d4,
  rate: 1.8,
  share: 0.75,
  reach: 0.3,
};

/** On a speed hump: how far a body leans over its wheels, and how far it is off its shadow, m. */
export const BUMP = { leans: 0.22, lifts: 0.35 };

/** How far from the middle of a stall its vendor stands, in columns or rows, for each of `SIZES`. */
export const STALL_ROOM = [
  [7, 5],
  [6, 4],
  [5, 3],
  [3, 2],
  [2, 1],
] as const;

/** How many times a second whoever hangs there or is dizzy turns or swings, and which way in turn. */
export const SWING = 3,
  WOBBLE = [0, 1, 0, -1] as const;

/** The brackets round whom the camera follows. */
export const FOLLOWED = 0xffd35c;

/** How tall whoever has no height of their own is, m, and how high up birds fly. */
export const TALL = {
  dog: 0.6,
  cat: 0.35,
  bird: 0.2,
  canopy: 2.4,
  stage: 0.9,
  flies: 8,
  hen: 0.45,
  rooster: 0.5,
  chick: 0.15,
  thin: 0.1,
  /** Up over a cart, and in a hand. */
  parasol: 2,
  hand: 1,
  tarp: 2.2,
  flutters: 0.5,
} as const;

/** Where what answers a click is seen (touches.ts `TouchLayer`). */
export const LAID = {
  water: CellBit.boat,
  ground: CellBit.person,
  flood: CellBit.vehicle | CellBit.person,
  over: CellBit.bird,
} as const;
