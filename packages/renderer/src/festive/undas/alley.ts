/** The way into a cemetery from the street and on between its graves, which visitors and the priest take. */
import type { Place, Yard } from './ground';

/** How finely the ground is looked over, m, and how far from a grave's middle one walks past it. */
const STEP = 2.5;
const CLEAR = 1.7,
  ROOMY = 2.5;
/** As far as this from a street one comes in from it, m. */
const NEAR = 16;
/** Shorter than this, m, nobody walks there and nothing is sold: it is a few graves by a street. */
const LEAST = 20;
/** Whoever has room to walk takes these steps; between two rows it is slow. */
const COST = [9, 3, 1] as const;

export type Alley = {
  points: Place[];
  /** How far along each of them is, m. */
  ends: number[];
  length: number;
};
const alleys = new WeakMap<Yard, Alley | undefined>();

export function alleyOf(yard: Yard): Alley | undefined {
  if (!alleys.has(yard)) alleys.set(yard, laid(yard));
  return alleys.get(yard);
}

/** Where one is after `gone` m, `aside` m to the right, and the way ahead. */
export function along({ points, ends }: Alley, gone: number, aside = 0) {
  let i = 1;
  while (i < points.length - 1 && gone > ends[i]!) i++;
  const [a, b] = [points[i - 1]!, points[i]!];
  const long = ends[i]! - ends[i - 1]! || 1;
  const [dx, dy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const on = Math.min(long, Math.max(0, gone - ends[i - 1]!));
  return { x: a[0] + dx * on - dy * aside, y: a[1] + dy * on + dx * aside, dx, dy };
}

/** Marks what lies within a ring by a `value`, a row of places at a time. */
function grounds(
  within: Uint8Array,
  cols: number,
  rows: number,
  ring: readonly Place[],
  edge: number,
  value = 1,
) {
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * STEP - edge;
    const cuts: number[] = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!,
        b = ring[j]!;
      if (a[1] > y !== b[1] > y) cuts.push(((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]);
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const from = Math.max(0, Math.ceil((cuts[i]! + edge) / STEP - 0.5)),
        to = Math.min(cols, Math.floor((cuts[i + 1]! + edge) / STEP - 0.5) + 1);
      if (to > from) within.fill(value, row * cols + from, row * cols + to);
    }
  }
}

function laid(yard: Yard): Alley | undefined {
  const edge = 6;
  const cols = Math.ceil((yard.east + 2 * edge) / STEP),
    rows = Math.ceil((yard.south + 2 * edge) / STEP);
  const size = cols * rows;
  const middle = (cell: number): Place => [
    ((cell % cols) + 0.5) * STEP - edge,
    (Math.floor(cell / cols) + 0.5) * STEP - edge,
  ];
  // How far each place is from the next grave: 0 on one, 1 beside it, 2 where there is room.
  const room = new Uint8Array(size).fill(2);
  for (const { x, y } of yard.graves)
    for (let row = Math.floor((y + edge - ROOMY) / STEP); row <= (y + edge + ROOMY) / STEP; row++)
      for (
        let col = Math.floor((x + edge - ROOMY) / STEP);
        col <= (x + edge + ROOMY) / STEP;
        col++
      ) {
        if (col < 0 || row < 0 || col >= cols || row >= rows) continue;
        const cell = row * cols + col;
        const far = Math.hypot((col + 0.5) * STEP - edge - x, (row + 0.5) * STEP - edge - y);
        room[cell] = Math.min(room[cell]!, far < CLEAR ? 0 : far < ROOMY ? 1 : 2);
      }
  // On a drive one walks, however close the graves are.
  for (const [[ax, ay], [bx, by]] of yard.streets) {
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 1.5);
    for (let i = 0; i <= steps; i++) {
      const col = Math.floor((ax + ((bx - ax) * i) / steps + edge) / STEP),
        row = Math.floor((ay + ((by - ay) * i) / steps + edge) / STEP);
      if (col >= 0 && row >= 0 && col < cols && row < rows) room[row * cols + col] = 2;
    }
  }
  const within = new Uint8Array(size);
  for (const ring of yard.rings) grounds(within, cols, rows, ring, edge);
  for (const hole of yard.holes) grounds(within, cols, rows, hole, edge, 0);
  // From the graves' middle to everywhere else, by the easiest way.
  let [hx, hy] = [0, 0];
  for (const { x, y } of yard.graves) {
    hx += x / yard.graves.length;
    hy += y / yard.graves.length;
  }
  let start = -1,
    best = Infinity;
  for (let cell = 0; cell < size; cell++) {
    if (!within[cell] || room[cell]! < 2) continue;
    const [x, y] = middle(cell);
    const far = Math.hypot(x - hx, y - hy);
    if (far < best) [best, start] = [far, cell];
  }
  if (start < 0) return undefined;
  const spent = new Int32Array(size).fill(-1),
    back = new Int32Array(size).fill(-1);
  const queue: number[][] = [[start]];
  const steps = [1, -1, cols, -cols];
  for (let now = 0; now < queue.length; now++)
    for (const cell of queue[now] ?? []) {
      if (spent[cell] !== -1) continue;
      spent[cell] = now;
      const col = cell % cols;
      for (const step of steps) {
        const next = cell + step;
        if (next < 0 || next >= size || (step === 1 && col === cols - 1) || (step === -1 && !col))
          continue;
        if (!within[next] || spent[next] !== -1) continue;
        const due = now + COST[room[next] as 0 | 1 | 2];
        (queue[due] ??= []).push(next);
        // Who gets there first says where from.
        if (back[next] === -1 || due < spentBy(back[next]!, next)) back[next] = cell;
      }
    }
  function spentBy(from: number, to: number) {
    return spent[from]! + COST[room[to] as 0 | 1 | 2];
  }
  const toStreet = ([x, y]: Place) => {
    let least = Infinity;
    for (const [[ax, ay], [bx, by]] of yard.streets) {
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.min(
        1,
        Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)),
      );
      least = Math.min(least, Math.hypot(ax + dx * t - x, ay + dy * t - y));
    }
    return least;
  };
  // The gate is at the end of the easiest way to a street, and the other end as far in as it goes.
  let gate = -1,
    end = -1;
  let least = Infinity,
    most = -1;
  for (let cell = 0; cell < size; cell++) {
    const cost = spent[cell]!;
    if (cost < 0 || room[cell]! < 2) continue;
    const rim =
      !within[cell + 1] || !within[cell - 1] || !within[cell + cols] || !within[cell - cols];
    if (rim && cost < least && toStreet(middle(cell)) < NEAR) [least, gate] = [cost, cell];
  }
  const from = gate < 0 ? [hx, hy] : middle(gate);
  for (let cell = 0; cell < size; cell++) {
    const cost = spent[cell]!;
    if (cost < 0 || room[cell]! < 2 || cost > 90) continue;
    const [x, y] = middle(cell);
    const far = cost * STEP + 2 * Math.hypot(x - from[0], y - from[1]);
    if (far > most) [most, end] = [far, cell];
  }
  if (gate < 0) gate = end;
  const way = (to: number) => {
    const out = [];
    for (let cell = to; cell >= 0; cell = back[cell]!) out.push(cell);
    return out;
  };
  const [into, on] = [way(gate), way(end).reverse()];
  // The two have the first of their way from the middle in common.
  while (into.length > 1 && on.length > 1 && into.at(-2) === on[1]) {
    into.pop();
    on.shift();
  }
  const cells = [...into, ...on.slice(1)];
  if (cells.length < 6) return undefined;
  const raw = cells.map(middle);
  const smooth = raw.map((_, i) => {
    const part = raw.slice(Math.max(0, i - 3), i + 4);
    return [0, 1].map((k) => part.reduce((sum, at) => sum + at[k]!, 0) / part.length) as [
      number,
      number,
    ];
  });
  const points = smooth.filter((_, i) => i % 3 === 0 || i === smooth.length - 1);
  const ends = [0];
  for (let i = 1; i < points.length; i++)
    ends.push(ends[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1])); // prettier-ignore
  return ends.at(-1)! < LEAST ? undefined : { points, ends, length: ends.at(-1)! };
}
