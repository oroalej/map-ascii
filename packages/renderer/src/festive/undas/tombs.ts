/**
 * How the graves of a cemetery are laid out up close, where each is a small slab of its own: the map
 * has them wall to wall, which in characters is a lattice. So a tomb is left out here and there: as many
 * as it takes for each row to have dark ground before it and each slab some beside it, and then whole
 * lines of them, for the paths between the blocks.
 */
import { clamp } from '../../scenes/stage';
import { alleyOf, along } from './alley';
import type { Yard } from './ground';

type Graves = Yard['graves'];

/** How many characters there are from one slab to the next at least, and from row to row. */
const APART = 3.6,
  BELOW = 2.2;
/** A row with so many lines to the next has its candles on a line of their own, not beside the slab. */
const ROOMY = 3.2;
/** How large a tomb is, m. */
const SLAB = [1.1, 2] as const;
/** A path after so many slabs, and after so many rows. */
const BLOCK = 8,
  ROWS = 3;
/** How far from the middle of the alley no tomb is in the way, m. */
const ALLEY = 1.5;

/** Who is no farther than so many m from one of the graves, across and down; good until the next is asked. */
function nearby(graves: Graves, size: number) {
  const cols = Math.ceil(graves.reduce((most, { x }) => Math.max(most, x), 0) / size) + 3;
  const cellOf = ({ x, y }: Graves[number]) => (Math.floor(y / size) + 1) * cols + Math.floor(x / size) + 1; // prettier-ignore
  const rows = Math.ceil(graves.reduce((most, { y }) => Math.max(most, y), 0) / size) + 3;
  const last = new Int32Array(cols * rows).fill(-1),
    before = new Int32Array(graves.length);
  graves.forEach((grave, i) => {
    const cell = cellOf(grave);
    before[i] = last[cell]!;
    last[cell] = i;
  });
  const found: number[] = [];
  return (grave: Graves[number]) => {
    const { x, y } = grave;
    const cell = cellOf(grave);
    found.length = 0;
    for (let at = cell - cols; at <= cell + cols; at += cols)
      for (let next = at - 1; next <= at + 1; next++)
        for (let n = last[next]!; n >= 0; n = before[n]!) {
          const one = graves[n]!;
          if (Math.abs(one.x - x) < size && Math.abs(one.y - y) < size) found.push(n);
        }
    return found;
  };
}

/** Counts the graves: which row each is in, and the how manieth of it, from any one of them. */
export function counted(graves: Graves): readonly [along: number, across: number] {
  // Whoever may be the next in a row, and across to the next one: first by a guess, then as they lie.
  let around = nearby(graves, 6);
  /** How far one is from another along the row of the first, and across it. */
  const off = (of: Graves[number], to: Graves[number], dx: number, dy: number) => {
    const [x, y] = [to.x - of.x, to.y - of.y];
    return [x * dx + y * dy, y * dx - x * dy] as const;
  };
  // A few hundred of them tell how far apart they are.
  const [beside, below]: [number[], number[]] = [[], []];
  for (let i = 0; i < graves.length; i += Math.ceil(graves.length / 300)) {
    const grave = graves[i]!;
    let [a, b] = [Infinity, Infinity];
    for (const n of around(grave)) {
      const [u, v] = off(grave, graves[n]!, grave.dx, grave.dy);
      if (n !== i && Math.abs(v) < 0.5) a = Math.min(a, Math.abs(u));
      if (Math.abs(u) < 1 && Math.abs(v) > 1.6) b = Math.min(b, Math.abs(v));
    }
    if (a < 6) beside.push(a);
    if (b < 6) below.push(b);
  }
  const middle = (all: number[], none: number) => all.sort((a, b) => a - b)[all.length >> 1] ?? none; // prettier-ignore
  const pitch = [middle(beside, SLAB[0] + 0.4), middle(below, SLAB[1] + 0.9)] as const;

  around = nearby(graves, 2.4 * pitch[0]);
  // First each row by itself, from any of its graves to both ends, the same way however it bends.
  const ways = graves.map(({ dx, dy }) => [dx, dy] as [number, number]);
  const lines: number[][] = [];
  const lineOf = new Int32Array(graves.length).fill(-1);
  for (let first = 0; first < graves.length; first++) {
    if (lineOf[first] !== -1) continue;
    const line = [first];
    lineOf[first] = lines.length;
    for (let next = 0; next < line.length; next++) {
      const i = line[next]!;
      const [dx, dy] = ways[i]!;
      for (const n of around(graves[i]!)) {
        if (lineOf[n] !== -1) continue;
        const [u, v] = off(graves[i]!, graves[n]!, dx, dy);
        if (Math.abs(v) > 0.3 * pitch[1] || Math.abs(u) > 2.4 * pitch[0]) continue;
        lineOf[n] = lines.length;
        graves[n]!.place = graves[i]!.place + Math.sign(u) * Math.max(1, Math.round(Math.abs(u) / pitch[0])); // prettier-ignore
        const [ox, oy] = ways[n]!;
        const same = ox * dx + oy * dy;
        // A stray one, whose closest is in another row, doesn't turn it.
        ways[n] = Math.abs(same) < 0.9 ? [dx, dy] : [ox * Math.sign(same), oy * Math.sign(same)];
        line.push(n);
      }
    }
    lines.push(line);
  }
  around = nearby(graves, 1.7 * pitch[1]);
  // Then row by row, each counted from the one beside it.
  const told = new Uint8Array(lines.length);
  for (let first = 0; first < lines.length; first++) {
    if (told[first]) continue;
    told[first] = 1;
    const queue = [first];
    for (let next = 0; next < queue.length; next++)
      for (const [k, i] of lines[queue[next]!]!.entries()) {
        // A few of a long row know all that are beside it.
        if (k % 4) continue;
        const { row, place } = graves[i]!;
        const [dx, dy] = ways[i]!;
        for (const n of around(graves[i]!)) {
          const other = lineOf[n]!;
          if (told[other]) continue;
          const [u, v] = off(graves[i]!, graves[n]!, dx, dy);
          if (Math.abs(v) < 0.6 * pitch[1] || Math.abs(v) > 1.5 * pitch[1] || Math.abs(u) > 0.7 * pitch[0]) continue; // prettier-ignore
          told[other] = 1;
          const turned = ways[n]![0] * dx + ways[n]![1] * dy < 0 ? -1 : 1;
          const from = place + Math.round(u / pitch[0]) - turned * graves[n]!.place;
          for (const one of lines[other]!) {
            graves[one]!.row = row + Math.sign(v);
            graves[one]!.place = from + turned * graves[one]!.place;
            ways[one] = [ways[one]![0] * turned, ways[one]![1] * turned];
          }
          queue.push(other);
        }
      }
  }
  return pitch;
}

/** Every how manieth, so that there is so much room for each. */
const everyOf = (room: number, least: number) => clamp(Math.ceil(least / room), 1, 4);
const turn = (n: number, of: number) => ((n % of) + of) % of;
export const isLaid = ({ row, place }: Graves[number], every: number, rows: number) =>
  turn(row, rows) === 0 &&
  turn(place, every) === 0 &&
  turn(row / rows, ROWS + 1) < ROWS &&
  turn(place / every, BLOCK + 1) < BLOCK;

/** The graves in the way of whoever walks along the alley. */
const ways = new WeakMap<Yard, ReadonlySet<number>>();
function onWay(yard: Yard) {
  let found = ways.get(yard);
  if (!found) {
    const alley = alleyOf(yard);
    // By squares of a meter.
    const key = (x: number, y: number) => Math.floor(x) * 4096 + Math.floor(y);
    const taken = new Set<number>();
    for (let gone = 0; alley && gone < alley.length; gone++) {
      const { x, y } = along(alley, gone);
      for (let i = -ALLEY; i <= ALLEY; i++)
        for (let j = -ALLEY; j <= ALLEY; j++) taken.add(key(x + i, y + j));
    }
    found = new Set(yard.graves.flatMap(({ x, y }, n) => (taken.has(key(x, y)) ? [n] : [])));
    ways.set(yard, found);
  }
  return found;
}

/** What the tombs of a yard look like at a scale, in characters. */
export type Layout = {
  /** How large a slab is. */
  cols: number;
  rows: number;
  /** Whether its candles have a line of their own, at its foot. */
  roomy: boolean;
  /** The graves that are drawn, by their number. */
  has: (grave: number) => boolean;
};
const layouts = new WeakMap<Yard, { key: string; layout: Layout }>();
export function layoutOf(yard: Yard, wide: number, tall: number): Layout {
  const key = `${wide}/${tall}`;
  const known = layouts.get(yard);
  if (known?.key === key) return known.layout;
  const { pitch, graves } = yard;
  let [dx, dy] = [0, 0];
  for (const grave of graves) {
    dx += Math.abs(grave.dx) / graves.length;
    dy += Math.abs(grave.dy) / graves.length;
  }
  const beside = pitch[0] * Math.hypot(dx / wide, dy / tall),
    below = pitch[1] * Math.hypot(dy / wide, dx / tall);
  const [every, rows] = [everyOf(beside, APART), everyOf(below, BELOW)];
  const [across, down] = [every * beside, rows * below];
  const way = onWay(yard);
  const layout = {
    cols: clamp(Math.round(SLAB[0] / wide), 2, Math.max(2, Math.floor(across) - 2)),
    rows: clamp(Math.floor(down - BELOW), 1, Math.max(1, Math.round(SLAB[1] / tall))),
    roomy: down > ROOMY,
    has: (n: number) => isLaid(graves[n]!, every, rows) && !way.has(n),
  };
  layouts.set(yard, { key, layout });
  return layout;
}

/** The first column and row of a slab, by where its middle is in characters. */
export const cornerOf = ({ cols, rows }: Layout, x: number, y: number) =>
  [Math.round(x - cols / 2), Math.round(y - rows / 2)] as const;
/** Where the `k`th of its candles is: at its foot if there is room, or else beside it but for a few. */
export function candleAt(layout: Layout, x: number, y: number, k: number) {
  const [col, row] = cornerOf(layout, x, y);
  return layout.roomy
    ? ([col + (k % (layout.cols + 1)), row + layout.rows] as const)
    : k > 1 && k & 1
      ? ([col + layout.cols - 1, row + layout.rows] as const)
      : ([col + layout.cols, row] as const);
}
