/**
 * The floodlights of a billboard, from where a city's pack says that they hang (`lamps`): how they light its
 * tarp, part by part, and how much of their light goes past it onto whatever is below. Both follow from one
 * lamp (`SOURCES.board`, and its beam, `FLOODS`), from how it is aimed, and from the size of the board.
 */
import { BOARD_LAMPS, type BillboardLook, type BoardLamps } from '@atlas/shared';
import { TOP } from '../drawings/board-top';
import { patterned, PATTERN } from '../drawings/upright';
import { FLOODS, packHeads } from '../life/lamp-shadows';
import { SOURCES, TARP } from '../life/light-sources';
import type { Shine } from '../screens/sources';

export const LAMPS = {
  /** They are aimed so far across their board, from the edge that they hang at. */
  aims: 0.6,
  /** So many places of each part of a tarp are asked how much light comes there, either way. */
  asks: 3,
  /** The light on a part of it that looks as dark as one without any, and as bright as it gets, lux. */
  seen: [12, 400],
  /** And how bright one looks that has no lamps at all, and the edge of that from above, in the steps of `PATTERN`. */
  none: 0,
  edge: 2,
} as const;

/** Where the lamps of a board are. One that nobody rents has none unless the pack says so. */
export const lampsOf = ({ lamps, empty }: Pick<BillboardLook, 'lamps' | 'empty'>): BoardLamps =>
  lamps ?? (empty ? {} : BOARD_LAMPS);

/** How a tarp is lit. */
export type Lighting = {
  /** Its front and its upper edge, as pieces of it are `lit` (drawings/upright.ts). */
  front: number;
  edge: number;
  /** What it throws back: how strong, candela, from how high up, m, and how much of the mean its left and right half have. */
  candela: number;
  high: number;
  halves: readonly [number, number];
  /** The lamps that shine down past it, if there are any. */
  floods?: NonNullable<Shine['floods']>;
};

type Size = { width: number; low: number; top: number };
/** How far down it goes on under a board, with another one below it, m; and whether one begins right over it. */
export type Stack = { low: number; closed: boolean };
/** What is over and under a board, of `all` that stand at the same place. A bare frame keeps no light off. */
export function stackOf(
  board: Size & Pick<BillboardLook, 'at'>,
  all: readonly (Size & Pick<BillboardLook, 'at' | 'empty'>)[],
): Stack {
  const others = all.filter(({ at, empty }) => !empty && at[0] === board.at[0] && at[1] === board.at[1]); // prettier-ignore
  const within = SOURCES.board.high;
  const under = others.filter(({ top, low }) => low < board.low && top > board.low - within);
  return {
    low: Math.min(board.low, ...under.map(({ low }) => low)),
    closed: others.some(({ low }) => low > board.low && low < board.top + within),
  };
}
/** Lux on a tarp, so many m to the right of its middle and over its lower edge. */
export function luxOn(
  { width, low, top }: Size,
  lamps: BoardLamps,
  right: number,
  up: number,
): number {
  const { reach = BOARD_LAMPS.reach } = lamps;
  const { high: over, candela } = SOURCES.board;
  const tall = top - low;
  const down = over + LAMPS.aims * tall;
  let lux = 0;
  const from = (places: readonly number[] | undefined, off: number) =>
    places?.forEach((at) => {
      const aside = right - width * (at - 0.5);
      const square = aside * aside + off * off + reach * reach;
      const far = Math.sqrt(square);
      const aimed = (off * down + reach * reach) / (far * Math.hypot(down, reach));
      lux += (candela * Math.max(0, aimed) ** FLOODS.beam * reach) / (square * far);
    });
  from(lamps.top, tall + over - up);
  from(lamps.foot, up + over);
  return lux;
}

/** All of it for one board. Without `lamps` it is dark. */
export function lightingOf(
  size: Size,
  lamps: BoardLamps,
  stack: Stack = { low: size.low, closed: false },
): Lighting {
  const { width, low, top } = size;
  const { across, down } = PATTERN;
  const parts: number[] = [];
  let [sum, high] = [0, 0];
  const halves: [number, number] = [0, 0];
  for (let row = 0; row < down; row++)
    for (let column = 0; column < across; column++) {
      let lux = 0;
      for (let i = 0; i < LAMPS.asks ** 2; i++) {
        const [x, y] = [(i % LAMPS.asks) + 0.5, Math.floor(i / LAMPS.asks) + 0.5];
        const right = width * ((column + x / LAMPS.asks) / across - 0.5);
        const up = (top - low) * (1 - (row + y / LAMPS.asks) / down);
        const one = luxOn(size, lamps, right, up) / LAMPS.asks ** 2;
        lux += one;
        high += one * (low + up);
      }
      parts.push(lux);
      sum += lux;
      halves[column < across / 2 ? 0 : 1] += lux;
    }
  if (!sum) {
    const plain = (step: number) => patterned(parts.map(() => step));
    return { front: plain(LAMPS.none), edge: plain(LAMPS.edge), candela: 0, high: (low + top) / 2, halves: [1, 1] }; // prettier-ignore
  }
  const [from, to] = LAMPS.seen;
  const steps = parts.map((lux) => {
    const seen = Math.log(Math.max(lux, from) / from) / Math.log(to / from);
    return Math.round(Math.min(1, seen) * PATTERN.steps);
  });
  // From above all of it is seen in its edge.
  const most = steps.map((_, i) => {
    const column = i % across;
    return Math.max(LAMPS.edge, ...steps.filter((_, k) => k % across === column));
  });
  const { reach = BOARD_LAMPS.reach, top: over } = lamps;
  return {
    front: patterned(steps),
    edge: patterned(most),
    candela: ((TARP / Math.PI) * sum * width * (top - low)) / parts.length,
    high: high / sum,
    halves: halves.map((lux) => (2 * lux) / sum) as [number, number],
    ...(over && {
      floods: {
        heads: packHeads(over, stack.closed),
        before: reach,
        near: reach / (SOURCES.board.high + LAMPS.aims * (top - low)),
        widens: SOURCES.board.high + top - stack.low,
      },
    }),
  };
}

type Color = readonly number[];
/**
 * What it all throws on whatever is below: its tarp, `up` so far, in its `color`, and its lamps past that, in theirs.
 * `backed`: there is a tarp on its other side.
 */
export function shinesOf(
  { at, way, half }: Required<Pick<Shine, 'at' | 'way' | 'half'>>,
  { top, low }: Pick<Size, 'top' | 'low'>,
  { candela, high, halves, floods }: Lighting,
  up: number,
  color: Color,
  lamp: Color,
  backed = false,
): Shine[] {
  const shines: Shine[] = [];
  const dyed = (part: number) => color.map((one) => one * part);
  const colors = [dyed(halves[0]), dyed(halves[1])] as const;
  if (candela * up)
    shines.push({
      at,
      way,
      half,
      source: { high, candela: candela * up, size: top - low },
      colors,
    });
  if (floods) {
    // The middle of a beam is brighter than what goes straight down.
    const source = { ...SOURCES.board, high: top + SOURCES.board.high, candela: SOURCES.board.candela * (1 + floods.near ** 2) ** (-FLOODS.beam / 2) }; // prettier-ignore
    // With no tarp there is nothing in its way, or only the one on the other side.
    const open = up ? {} : backed ? { before: floods.before + FLOODS.thick } : { widens: 0 };
    shines.push({ at, way, ahead: TOP.deep + floods.before, half, source, colors: [lamp, lamp], floods: { ...floods, ...open } }); // prettier-ignore
  }
  return shines;
}
