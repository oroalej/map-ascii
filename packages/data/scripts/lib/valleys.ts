/**
 * The valleys that cold air runs down at night (`<city>.relief.json`, DATA.md §2 step 9): the ways
 * that water would take off a mountain by the elevation model alone, so also where nobody has mapped
 * a creek, and how wide the ground lies open on either side of them.
 *
 * The land is filled until all of it has a way down (Priority-Flood: Barnes, Lehman and Mulla, 2014,
 * https://doi.org/10.1016/j.cageo.2013.04.024), each place drains to the lowest of its neighbours,
 * and a valley is where enough of it comes together.
 */
import { VALLEY_STEP, type BBox, type LngLat, type Valley } from '@atlas/shared';
import { localFrame, simplifyLine } from './geo';
import type { Heights } from './runoff-heights';

export const VALLEYS = {
  /** What has to drain through a place for a valley, m². */
  drains: 400_000,
  /** Where cold air starts from: no higher than this, m. Above it is the forest of the top. */
  top: 1000,
  /** A valley is looked at down to where the plain is as low as this, m. */
  plain: 14,
  /** One that comes from no higher than this is only a ditch in the plain, m. */
  head: 70,
  /**
   * How far down from `top` a head counts as that lies lower, m, to each e-fold: as far as the longest
   * valley is by then, so that the air of all of them gets lower at the same time.
   */
  falls: 4000,
  /** The air in it is this deep: the ground on either side is in it up to so high over its bed, m. */
  deep: 9,
  /** How far that is at least and at most, m. */
  half: [35, 170],
  /** How far apart its points are, m, about, and how far they may be moved for that. */
  stray: 14,
} as const;

/** The cells beside one, clockwise. */
const BESIDE = [-1, 0, 1, -1, 1, -1, 0, 1].map(
  (dx, i) => [dx, i < 3 ? -1 : i < 5 ? 0 : 1] as const,
);

/** Cells by their height, the lowest first. */
class Lowest {
  private cells: number[] = [];
  constructor(private key: Float64Array) {}
  get size() {
    return this.cells.length;
  }
  push(cell: number) {
    const { cells, key } = this;
    let at = cells.length;
    cells.push(cell);
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (key[cells[up]!]! <= key[cell]!) break;
      cells[at] = cells[up]!;
      at = up;
    }
    cells[at] = cell;
  }
  pop(): number {
    const { cells, key } = this;
    const first = cells[0]!,
      last = cells.pop()!;
    if (!cells.length) return first;
    let at = 0;
    for (;;) {
      let to = 2 * at + 1;
      if (to >= cells.length) break;
      if (to + 1 < cells.length && key[cells[to + 1]!]! < key[cells[to]!]!) to++;
      if (key[cells[to]!]! >= key[last]!) break;
      cells[at] = cells[to]!;
      at = to;
    }
    cells[at] = last;
    return first;
  }
}

/** Which cell each drains to (-1 at the edge), and the cells in the order that they were reached. */
export function drained({ values, across, down }: Heights) {
  const size = across * down;
  const level = Float64Array.from(values);
  const next = new Int32Array(size).fill(-1);
  const seen = new Uint8Array(size);
  const order = new Int32Array(size);
  const open = new Lowest(level);
  for (let i = 0; i < size; i++) {
    const [x, y] = [i % across, Math.floor(i / across)];
    if (x && y && x < across - 1 && y < down - 1) continue;
    seen[i] = 1;
    open.push(i);
  }
  let count = 0;
  while (open.size) {
    const cell = open.pop();
    order[count++] = cell;
    const [x, y] = [cell % across, Math.floor(cell / across)];
    for (const [dx, dy] of BESIDE) {
      if (x + dx < 0 || y + dy < 0 || x + dx >= across || y + dy >= down) continue;
      const to = cell + dy * across + dx;
      if (seen[to]) continue;
      seen[to] = 1;
      // A hollow fills up to its lowest edge, and still falls a little toward it.
      level[to] = Math.max(level[to]!, level[cell]! + 1e-3);
      next[to] = cell;
      open.push(to);
    }
  }
  // Out of a hollow it goes the way it was filled from, elsewhere down the steepest side.
  for (let i = 0; i < size; i++) {
    if (next[i]! < 0) continue;
    const [x, y] = [i % across, Math.floor(i / across)];
    let steepest = 0;
    for (const [dx, dy] of BESIDE) {
      if (x + dx < 0 || y + dy < 0 || x + dx >= across || y + dy >= down) continue;
      const to = i + dy * across + dx;
      const fall = (level[i]! - level[to]!) / Math.hypot(dx, dy);
      if (fall > steepest) [steepest, next[i]] = [fall, to];
    }
  }
  return { level, next, order };
}

/** The valleys within `bounds`; `heights` should reach past them, up to where they come from. */
export function valleysOf(heights: Heights, bounds: BBox): Valley[] {
  const { values, across, west, north, step } = heights;
  const frame = localFrame([(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]);
  const place = (cell: number): LngLat => [
    west + (cell % across) * step[0],
    north - Math.floor(cell / across) * step[1],
  ];
  const [ox, oy] = frame.toMeters(place(0));
  const [ex, ey] = frame.toMeters(place(across + 1));
  const cell = [Math.abs(ex - ox), Math.abs(ey - oy)] as const;
  const { next, order } = drained(heights);

  const area = new Float64Array(values.length).fill(cell[0] * cell[1]);
  /** How high the highest valley begins that runs through here, m, and how far down it has come, m. */
  const head = new Float64Array(values.length);
  const run = new Float64Array(values.length);
  for (let i = order.length - 1; i >= 0; i--) {
    const at = order[i]!,
      to = next[at]!;
    if (to < 0) continue;
    area[to]! += area[at]!;
    const [dx, dy] = [(to % across) - (at % across), Math.floor(to / across) - Math.floor(at / across)]; // prettier-ignore
    if (values[at]! > VALLEYS.top || area[at]! < VALLEYS.drains) continue;
    head[at] = Math.max(head[at]!, values[at]!);
    if (!run[at]) run[at] = VALLEYS.falls * Math.log(VALLEYS.top / Math.max(1, values[at]!));
    run[to] = Math.max(run[to]!, run[at] + Math.hypot(dx * cell[0], dy * cell[1]));
    head[to] = Math.max(head[to]!, head[at]);
  }
  const is = (at: number) =>
    at >= 0 &&
    area[at]! >= VALLEYS.drains &&
    head[at]! >= VALLEYS.head &&
    values[at]! <= VALLEYS.top &&
    values[at]! >= VALLEYS.plain;
  const into = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) if (is(i) && next[i]! >= 0) into[next[i]!]!++;

  /** How far the ground stays low to one side, m. */
  const openTo = (at: number, x: number, y: number) => {
    const bed = values[at]!;
    let far = 0;
    for (; far < VALLEYS.half[1]; far += cell[1] / 2) {
      const col = Math.round((at % across) + (x * far) / cell[0]);
      const row = Math.round(Math.floor(at / across) + (y * far) / cell[1]);
      const there = values[row * across + col];
      if (there === undefined || there > bed + VALLEYS.deep) break;
    }
    return far;
  };
  const inside = ([lng, lat]: LngLat) =>
    lng >= bounds[0] && lng <= bounds[2] && lat >= bounds[1] && lat <= bounds[3];
  const valleys: Valley[] = [];
  for (let start = 0; start < values.length; start++) {
    // From each head and each place where two meet, down to the next.
    if (!is(start) || into[start] === 1) continue;
    const cells = [start];
    let at = next[start]!;
    while (is(at)) {
      cells.push(at);
      if (into[at] !== 1) break;
      at = next[at]!;
    }
    // Only as much of it as the map shows, and a little more for its end not to be seen.
    const shown = cells.map(place).map(inside);
    const [first, last] = [shown.indexOf(true), shown.lastIndexOf(true)];
    if (first < 0) continue;
    const kept = cells.slice(Math.max(0, first - 4), last + 5);
    if (kept.length < 3) continue;
    const spots = kept.map(place);
    // Off the grid's own directions.
    const smooth = spots.map((spot, i) => {
      const some = i && i < spots.length - 1 ? spots.slice(Math.max(0, i - 3), i + 4) : [spot];
      return [0, 1].map((k) => some.reduce((sum, p) => sum + p[k]!, 0) / some.length) as LngLat;
    });
    const line = simplifyLine(smooth, VALLEYS.stray);
    let near = 0;
    const half = line.map((spot, i) => {
      const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!].map(
        frame.toMeters,
      ) as [LngLat, LngLat];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const side = [(b[1] - a[1]) / long, (b[0] - a[0]) / long] as const;
      // The cell that this point came from: they come in the same order.
      const off = (j: number) => {
        const [x, y] = frame.toMeters(smooth[j]!),
          [px, py] = frame.toMeters(spot);
        return Math.hypot(x - px, y - py);
      };
      for (let j = near; j < smooth.length; j++) if (off(j) < off(near)) near = j;
      const wide = (openTo(kept[near]!, ...side) + openTo(kept[near]!, -side[0], -side[1])) / 2;
      return Math.min(VALLEYS.half[1], Math.max(VALLEYS.half[0], wide));
    });
    const steps = line.map((spot) => spot.map((v) => Math.round(v / VALLEY_STEP)));
    valleys.push({
      line: steps.flatMap((to, i) => to.map((v, k) => v - (i ? steps[i - 1]![k]! : 0))),
      half: half.map((m) => Math.round(m / 10)),
      from: Math.round(run[kept[0]!]! / 10) * 10,
    });
  }
  return valleys;
}
