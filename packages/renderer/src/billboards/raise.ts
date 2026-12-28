/** A billboard as lines and flat pieces (drawings/upright.ts): its steel, its lamps, and its tarps as they are. */
import { BILLBOARD, BOARD_LAMPS, type BillboardLook } from '@atlas/shared';
import { boxOf, STEEL_RIM, topOf, type Character, type Rim } from '../drawings/board-top';
import type { Spot, Uprights } from '../drawings/upright';
import { letter } from '../shaders/drawings';
import { SOURCES } from '../life/light-sources';
import { lampsOf, lightingOf, type Lighting } from './lamps';
import { ADS, WAVES, type AdPicture, type BoardPicture } from './ads';

export const STEEL = {
  /** How far out its posts stand, as a share of half its width; and what holds it up from behind, m. */
  posts: 0.64,
  leans: 5,
  /** The walk in front of a side, m, and how many rows of characters before it its lamps are at least. */
  walk: 1,
  rows: 1.2,
  ink: 0xc6d0dc,
  dim: 0x8c97a6,
  /** What an empty one is of, which nothing lights by night but the city around it (`TOP.unlit`). */
  bare: 0xdfe7f4,
} as const;

/** A tarp on one side of a board, or off it. */
export type Tarp = {
  ad: number;
  /** The wave that goes through it, if the wind is in it. */
  wave?: number | undefined;
  /** How much of it is up, 0-1, from below: the rest is rolled up. */
  up?: number;
  /** Only its shreds are left, in one of their two looks. */
  torn?: 0 | 1 | undefined;
  /** What came off: held by one edge, or loose. In m from the board's middle, east, south and up. */
  loose?: { corner: Spot; along: Spot; up: Spot; lies?: boolean } | undefined;
};
/** Those of its two sides, of its front alone, or of neither. */
export type Tarps = readonly [Tarp?, Tarp?];
export type Board = Omit<BillboardLook, 'id'>;
export type Side = 0 | 1;
const UNLIT = lightingOf(BILLBOARD, {});

/** How wide a board is, and how high up its steel begins and its lower and upper edge are, m. */
export const sizeOf = ({ width = BILLBOARD.width, low = BILLBOARD.low, top = BILLBOARD.top, foot = 0 }: Pick<Board, 'width' | 'low' | 'top' | 'foot'>) => ({ width, low, top, foot }); // prettier-ignore

/** The way along a board for whoever is before its front, to the right, and the way that faces; east and south. */
export function waysOf({ facing }: Pick<Board, 'facing'>) {
  const turn = (facing * Math.PI) / 180;
  const out = [Math.sin(turn), -Math.cos(turn)] as const;
  return { out, along: [out[1], -out[0]] as const };
}

export function raiseBoard(
  list: Uprights<BoardPicture>,
  board: Board,
  tarps: Tarps,
  { front, edge }: Pick<Lighting, 'front' | 'edge'>,
  powered: boolean,
  character: Character,
) {
  const { at, single } = board;
  const { width, low, top, foot } = sizeOf(board);
  const { along, out } = waysOf(board);
  const [x, y] = list.at(at);
  /** So many m to the right of its middle, out of its front, and up. */
  const spot = (right: number, front: number, high: number): Spot => [
    x + (along[0] * right + out[0] * front) * list.meter,
    y + (along[1] * right + out[1] * front) * list.meter,
    high,
  ];
  const box = boxOf(width / 2, character);
  const { half, deep } = box;
  const post = half * STEEL.posts;
  for (const right of [-post, post]) {
    list.line(spot(right, 0, foot), spot(right, 0, low), { ink: STEEL.ink, thick: true });
    if (single)
      list.line(spot(right, -STEEL.leans, foot), spot(right, 0, top - 1), { ink: STEEL.dim });
  }
  // Where its lower edge is right over the roof there is no room for one.
  if (low > foot + 1.8)
    list.sheet(spot(-post, 0, foot + 1.2), spot(post, 0, foot + 1.2), spot(-post, 0, low), { front: 'legs', every: 4.5, ink: STEEL.dim }); // prettier-ignore

  const panel = (side: Side, from: number, to: number) => {
    const way = side ? -1 : 1;
    return [
      spot(-half * way, deep * way, from),
      spot(half * way, deep * way, from),
      spot(-half * way, deep * way, to),
    ] as const;
  };
  // Without power what has lamps is as dark as what has none.
  const [lit, along_] = powered ? [front, edge] : [UNLIT.front, UNLIT.edge];
  const bare = {
    front: 'frame',
    back: null,
    every: 3,
    ink: STEEL.bare,
    lit: STEEL_RIM.lit,
  } as const;
  const rims: [Rim<BoardPicture>, Rim<BoardPicture>] = [STEEL_RIM, STEEL_RIM];
  ([0, 1] as const).forEach((side) => {
    const tarp = tarps[side];
    const up = !tarp || tarp.loose || tarp.torn !== undefined ? 0 : (tarp.up ?? 1);
    const high = low + (top - low) * up;
    if (up < 1) list.sheet(...panel(side, high, top), bare);
    if (!tarp) return;
    const { ink } = ADS[tarp.ad]!;
    const printed = { back: null, ink, lit };
    if (tarp.torn !== undefined)
      list.sheet(...panel(side, low, top), { front: tarp.torn ? 'shreds~' : 'shreds', ...printed });
    else if (up > 0)
      list.sheet(...panel(side, low, high), { front: pictureOf(tarp), ...printed, fits: true });
    // From above only the edge is seen by which it is fastened up there.
    if (up === 1) rims[side] = { ink, lit: along_, words: `rim${tarp.ad}` };
    // Its roll, at the edge that is let down or pulled up.
    if (tarp.up !== undefined && up < 1) {
      const [from, to] = panel(side, high, high);
      list.line(from, to, { ink, glyph: letter('=') });
    }
    const way = side ? -1 : 1;
    const walk = deep + STEEL.walk;
    list.line(spot(-half, way * walk, low), spot(half, way * walk, low), { ink: STEEL.dim });
  });
  topOf(list, spot, box, [low, top], rims, character);
  // Its lamps, on their arms: those of a bare frame are off.
  const { reach = BOARD_LAMPS.reach, ...edges } = lampsOf(board);
  ([0, 1] as const).forEach((side) => {
    if (side && (single || board.empty)) return;
    const way = side ? -1 : 1;
    const out_ = way * (deep + Math.max(reach, STEEL.rows * character[1]));
    const hang = (places: readonly number[] = [], from: number, high: number) => {
      for (const at of places) {
        const right = way * half * (2 * at - 1);
        // From past its edge on, which has the ad's word.
        list.line(spot(right, way * (deep + 0.6 * character[1]), from), spot(right, out_, high), { ink: STEEL.dim }); // prettier-ignore
        list.stamp(spot(right, out_, high), 'flood', { on: powered && tarps[side] ? 0 : -1 });
      }
    };
    hang(edges.top, top, top + SOURCES.board.high);
    hang(edges.foot, low, low - SOURCES.board.high);
  });
  for (const tarp of tarps) {
    if (!tarp?.loose) continue;
    const { corner, along: runs, up, lies } = tarp.loose;
    const place = ([east, south, high]: Spot, from: Spot = [x, y, 0]): Spot => [
      from[0] + east * list.meter,
      from[1] + south * list.meter,
      from[2] + high,
    ];
    const start = lies ? place(corner) : place(corner, spot(0, tarp === tarps[1] ? -deep : deep, 0)); // prettier-ignore
    const front: BoardPicture = lies ? 'heap' : pictureOf(tarp);
    list.sheet(start, place(runs, start), place(up, start), { front, back: lies ? 'heap' : 'blank', ink: ADS[tarp.ad]!.ink, ...(!lies && { fits: true, lit }) }); // prettier-ignore
  }
}

const pictureOf = ({ ad, wave }: Tarp): AdPicture =>
  wave === undefined ? `ad${ad}` : `ad${ad}~${wave % WAVES}`;
