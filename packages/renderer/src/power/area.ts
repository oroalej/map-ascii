/**
 * What goes dark when a storm brings a line down (power.ts): not only the block of the lamp there, as
 * in a brownout of the visitor's (block.ts), but the blocks round it as well, a whole neighborhood
 * whose edge runs along the middles of streets. Worked out once for each.
 */
import { project } from '../camera';
import { LifeLine } from '../life/geometry';
import {
  besideStreet,
  CELL,
  FIRM,
  gridRound,
  SOFT,
  streetLines,
  type BlockLamp,
  type StreetTile,
} from './block';
import type { Block } from './outage';

/**
 * The grid has `size` cells to a side. The blocks nearest to the lamp are taken first, each whole,
 * until there are `enough` m², and never more than `most`; none of less than `least`, and none that
 * goes on farther than `reach` m from the lamp. One that does, or that has more than `large` m², is
 * cut up into lots of `lot` m, as straight as the lamp's own street, and ends between two of them.
 */
export const AREA = {
  size: 256,
  enough: 145_000,
  most: 180_000,
  least: 800,
  large: 45_000,
  reach: 290,
  lot: 75,
  /** It goes dark, and light again, in so many steps at most, some blocks at a time. */
  steps: 9,
} as const;
const { size: SIZE } = AREA;
const CELLS = SIZE * SIZE;
const M2 = CELL * CELL;
const SIDES = [1, -1, SIZE, -SIZE] as const;
const AROUND = [...SIDES, SIZE + 1, SIZE - 1, 1 - SIZE, -SIZE - 1] as const;
/** Where a cell is, in cells east and south of the lamp's. */
const eastOf = (cell: number) => (cell % SIZE) - SIZE / 2;
const southOf = (cell: number) => Math.floor(cell / SIZE) - SIZE / 2;

/** Between two blocks lies a street, or the rails. A river ends it. */
const ENDS = {
  [LifeLine.roadMajor]: SOFT,
  [LifeLine.roadMid]: SOFT,
  [LifeLine.roadMinor]: SOFT,
  [LifeLine.rail]: SOFT,
  [LifeLine.river]: FIRM,
};
/** What is too far off. */
const BEYOND = 3;
/** Two blocks are neighbors over so many cells of street. */
const WIDE = 3;

/** A block: how many cells it has, how far from the lamp they are on average, cells, whether none is too far, and those beside it. */
type Part = { cells: number; away: number; whole: boolean; beside: Set<number> };

/** Which block each cell is in, from 1 on; 0 on the lines between them. */
function partsOf(lines: Uint8Array, lamp: BlockLamp) {
  const of = new Uint16Array(CELLS);
  const parts: Part[] = [];
  const add = () => parts.push({ cells: 0, away: 0, whole: true, beside: new Set() }) - 1;
  add();
  const [x, y] = project(...lamp.at, 0),
    [cx, cy] = project(...lamp.center, 0);
  const wide = Math.hypot(x - cx, y - cy) || 1;
  // Off the lamp's street, and a lot, in cells; every other row of lots is half a lot on.
  const [east, south] = [(x - cx) / wide, (y - cy) / wide];
  const LOT = AREA.lot / CELL;
  const reach = AREA.reach / CELL;
  // Nothing beyond its reach is looked at.
  const aways = new Float32Array(CELLS);
  for (let cell = 0, s = -SIZE / 2; s < SIZE / 2; s++)
    for (let e = -SIZE / 2; e < SIZE / 2; e++, cell++) {
      aways[cell] = Math.sqrt(e * e + s * s);
      if (aways[cell]! > reach) lines[cell] = BEYOND;
    }
  const queue = new Int32Array(CELLS);
  for (let start = 0; start < CELLS; start++) {
    if (lines[start] || of[start]) continue;
    const id = add();
    let found = 1;
    let whole = true;
    queue[0] = start;
    of[start] = id;
    for (let i = 0; i < found; i++)
      for (let side = 0; side < SIDES.length; side++) {
        const to = queue[i]! + SIDES[side]!;
        if (lines[to]) whole &&= lines[to] !== BEYOND;
        else if (!of[to]) {
          of[to] = id;
          queue[found++] = to;
        }
      }
    const lots = !whole || found * M2 > AREA.large ? new Map([[NaN, id]]) : undefined;
    let lot = NaN;
    let own = id;
    for (let i = 0; i < found; i++) {
      const cell = queue[i]!;
      if (lots) {
        const e = eastOf(cell);
        const s = southOf(cell);
        const row = Math.floor((e * east + s * south) / LOT + 0.05);
        const next = row * 64 + Math.floor((s * east - e * south) / LOT + 0.5 * (row & 1) + 0.3);
        if (next !== lot) {
          lot = next;
          own = lots.get(lot) ?? add();
          lots.set(lot, own);
        }
        of[cell] = own;
      }
      const part = parts[own]!;
      part.cells++;
      part.away += aways[cell]!;
      if (aways[cell]! > reach - 1) part.whole = false;
    }
  }
  // One that was cut up has nothing left.
  for (const part of parts) part.away = part.cells ? part.away / part.cells : Infinity;
  // Who is beside whom: across, and down.
  for (const along of [1, SIZE])
    for (let line = 0; line < SIZE; line++) {
      let last = 0;
      let since = 0;
      for (let i = 0; i < SIZE; i++) {
        const cell = (along === 1 ? line * SIZE : line) + i * along;
        const id = of[cell]!;
        if (!id) {
          since = lines[cell] === SOFT ? since + 1 : Infinity;
          continue;
        }
        if (last && last !== id && since <= WIDE) {
          parts[last]!.beside.add(id);
          parts[id]!.beside.add(last);
        }
        last = id;
        since = 0;
      }
    }
  return { of, parts };
}

export function areaAround(lamp: BlockLamp, tiles: readonly StreetTile[]): Block {
  const block = gridRound(lamp.at, SIZE);
  const { order } = block;
  const lines = streetLines(tiles, block, ENDS);
  const { of, parts } = partsOf(lines, lamp);
  const [enough, most] = [AREA.enough / M2, AREA.most / M2];
  // Off its street, which may have two lines.
  let home = 0;
  for (let far = 1.5; !home && far < 12; far += 0.5) home = of[besideStreet(lamp, SIZE, far)]!;
  home ||= parts.reduce((best, { away }, id) => (id && away < parts[best]!.away ? id : best), 1);
  const taken = new Set([home]);
  let count = parts[home]!.cells;
  /** The nearest beside what it has, of those that are `right`. */
  const take = (right: (part: Part) => boolean) => {
    let next = 0;
    for (const one of taken)
      for (const id of parts[one]!.beside) {
        const part = parts[id]!;
        if (taken.has(id) || count + part.cells > most || !right(part)) continue;
        if (!next || part.away < parts[next]!.away) next = id;
      }
    if (next) taken.add(next);
    count += parts[next]!.cells;
    return next;
  };
  while (count < enough && take(({ whole, cells }) => whole && cells >= AREA.least / M2));

  // One after another, in even steps by how much ground there is.
  const { steps } = AREA;
  const orders = new Uint8Array(parts.length);
  let before = 0;
  taken.delete(home);
  for (const id of [home, ...[...taken].sort((a, b) => parts[a]!.away - parts[b]!.away)]) {
    const step = Math.min(steps - 1, Math.floor((steps * before) / count));
    orders[id] = 1 + Math.round((254 * step) / (steps - 1));
    before += parts[id]!.cells;
  }
  of.forEach((id, cell) => (order[cell] = orders[id]!));
  // As far as the middles of the streets, each with the first of the blocks beside it.
  lines.forEach((line, cell) => {
    if (!line || line === BEYOND) return;
    let first = 256;
    for (const by of AROUND) {
      const beside = orders[of[cell + by] ?? 0]!;
      if (beside && beside < first) first = beside;
    }
    order[cell] = first & 255;
  });
  order[(SIZE / 2) * SIZE + SIZE / 2] ||= 1;
  fillHoles(order);
  return { ...block, far: AREA.reach, steps };
}

/** Nothing that lies between them stays lit: it goes dark with what is beside it to the west. */
function fillHoles(order: Uint8Array) {
  // All the way round it from a corner; it never reaches the sides of the grid.
  const outside = new Uint8Array(CELLS);
  const queue = new Int32Array(CELLS);
  outside[0] = 1;
  let found = 1;
  for (let i = 0; i < found; i++) {
    const cell = queue[i]!;
    const col = cell % SIZE;
    for (let side = 0; side < SIDES.length; side++) {
      const step = SIDES[side]!;
      const to = cell + step;
      if (to < 0 || to >= CELLS || (step === 1 && col === SIZE - 1) || (step === -1 && !col))
        continue;
      if (order[to] || outside[to]) continue;
      outside[to] = 1;
      queue[found++] = to;
    }
  }
  for (let cell = 1; cell < CELLS; cell++)
    if (!order[cell] && !outside[cell]) order[cell] = order[cell - 1]!;
}
