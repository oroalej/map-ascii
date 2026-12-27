/**
 * Where a street's name goes: along the longest stretch that is straight enough for it. OpenStreetMap
 * cuts a street into a new line at every crossing where anything about it changes, so the lines of one
 * name are followed from end to end first, or hardly any stretch would have room for its name.
 */
import { distinct } from './road-lines';
import type { TilePoint } from './tile-space';

/** How far a street may be off the straight line that its name is written on, m. */
export const NAME_BENDS = 4;
/** How sharply a street may turn from one of its lines into the next, radians. */
const FOLLOWS = Math.PI / 3;

/** A straight stretch of a street, and where on it the middle of the line it was asked for is. */
export type Run = { from: TilePoint; to: TilePoint; mid: TilePoint; angle: number };

type Line = readonly TilePoint[];
const key = ({ x, y }: TilePoint) => `${x},${y}`;
const angleOf = (a: TilePoint, b: TilePoint) => Math.atan2(b.y - a.y, b.x - a.x);
const turnOf = (a: number, b: number) =>
  Math.abs(((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI);

/** The points of the lines that follow on `line`'s last point, one after another, each used once. */
function onwards(line: Line, ends: ReadonlyMap<string, Line[]>, used: Set<Line>): TilePoint[] {
  const found: TilePoint[] = [];
  let [before, end] = [line.at(-2)!, line.at(-1)!];
  for (;;) {
    const way = angleOf(before, end);
    let next: TilePoint[] | undefined, of: Line | undefined;
    let least = FOLLOWS;
    for (const other of ends.get(key(end)) ?? []) {
      if (used.has(other)) continue;
      const on = key(other[0]!) === key(end) ? [...other] : [...other].reverse();
      const turn = turnOf(angleOf(on[0]!, on[1]!), way);
      if (turn < least) [next, of, least] = [on, other, turn];
    }
    if (!next || !of) return found;
    used.add(of);
    found.push(...next.slice(1));
    [before, end] = [next.at(-2)!, next.at(-1)!];
  }
}

/** Whether all points between two of a line lie within `bends` of the straight line between those. */
function straight(line: Line, from: number, to: number, bends: number): boolean {
  const a = line[from]!,
    b = line[to]!;
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const long = Math.hypot(dx, dy);
  if (!long) return false;
  for (let i = from + 1; i < to; i++) {
    const [x, y] = [line[i]!.x - a.x, line[i]!.y - a.y];
    const along = (x * dx + y * dy) / long;
    if (along < 0 || along > long || Math.abs(x * dy - y * dx) / long > bends) return false;
  }
  return true;
}

/** The longest straight stretch of `line` that has the middle of its points `first` to `last` on it. */
function runThrough(line: Line, first: number, last: number, bends: number): Run | undefined {
  const lengths = line.map((p, i) => (i ? Math.hypot(p.x - line[i - 1]!.x, p.y - line[i - 1]!.y) : 0)); // prettier-ignore
  let half = 0;
  for (let i = first + 1; i <= last; i++) half += lengths[i]! / 2;
  let at = first + 1;
  while (at < last && half > lengths[at]!) half -= lengths[at++]!;
  let best: readonly [number, number] | undefined;
  let longest = 0;
  // The farther back it starts, the sooner it ends.
  for (let from = at - 1, to = line.length - 1; from >= 0; from--) {
    while (to >= at && !straight(line, from, to, bends)) to--;
    if (to < at) break;
    const long = Math.hypot(line[to]!.x - line[from]!.x, line[to]!.y - line[from]!.y);
    if (long > longest) [best, longest] = [[from, to], long];
  }
  if (!best) return;
  const [a, b] = [line[best[0]]!, line[best[1]]!];
  const share = half / lengths[at]!;
  const [p, q] = [line[at - 1]!, line[at]!];
  const [x, y] = [p.x + (q.x - p.x) * share - a.x, p.y + (q.y - p.y) * share - a.y];
  const t = (x * (b.x - a.x) + y * (b.y - a.y)) / longest ** 2;
  return {
    from: a,
    to: b,
    mid: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
    angle: angleOf(a, b),
  };
}

/**
 * For each of the lines of one street its run, or none for a line without length. Neighbors on a
 * straight street have the same run, each with its own middle.
 */
export function streetRuns(given: readonly Line[], bends: number): (Run | undefined)[] {
  const lines = given.map(distinct);
  const ends = new Map<string, Line[]>();
  for (const line of lines) {
    if (line.length < 2) continue;
    for (const end of [line[0]!, line.at(-1)!]) {
      const at = key(end);
      ends.set(at, [...(ends.get(at) ?? []), line]);
    }
  }
  return lines.map((line) => {
    if (line.length < 2) return;
    const used = new Set<Line>([line]);
    const after = onwards(line, ends, used);
    const before = onwards([...line].reverse(), ends, used).reverse();
    const all = [...before, ...line, ...after];
    return runThrough(all, before.length, before.length + line.length - 1, bends);
  });
}
