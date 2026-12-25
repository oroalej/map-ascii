/**
 * Vehicles beside each other: whoever passes or meets another is often closer to it than their
 * characters have room for, and one of the two would lose some of its own (glide.ts `hide`). So they
 * are drawn a little further apart, across their way, by no more than their characters take. Where
 * they really are stays the same, and so does everybody else's place. Those on foot who are there for
 * a while (`VisibleAgent.stays`) step out from under them the same way.
 */
import { letter } from '../shaders/drawings';
import { Role, type Stamp } from './stamps';

export const BESIDE = {
  /** How far apart they are drawn at most, in characters across their way: further off is another lane. */
  most: 0.8,
  /** Those that would need more are drawn that far apart no longer, and from so many times it on where they are. */
  gives: 1.7,
  /** They head along the same line, either way: the cosine between their ways. */
  along: 0.9,
  /** One right behind the other, closer to its line than so many characters, isn't beside it. */
  off: 0.15,
  /** So many characters along their way before they would be in each other's, they part already. */
  soon: 0.75,
  /** How fast they part and close up again, s. */
  seconds: 0.1,
  /** The most someone on foot steps out from under a vehicle, in characters. */
  afoot: 1.4,
} as const;

/** A vehicle as it is laid out: its drawing, and the px of its top left on the canvas. */
export type Beside = {
  stamp: Stamp;
  x: number;
  y: number;
  /** The way it heads on the canvas, one long, and half its length that way, px. */
  way: readonly [number, number];
  reach: number;
  /** It stays on the ground's characters: what is parked. The other one makes all the room. */
  stands: boolean;
};

/** Where the characters of a drawing are, in columns and rows from its middle, without its blinkers. */
const cellsOf = new WeakMap<Uint8Array, readonly number[]>();
function placesOf({ cols, rows, cells }: Stamp): readonly number[] {
  let places = cellsOf.get(cells);
  if (places) return places;
  const blinker = letter('*');
  const found: number[] = [];
  for (let at = 0; at < cols * rows; at++) {
    const role = cells[at * 2 + 1]!;
    if (role <= Role.clear || (role === Role.signal && cells[at * 2] === blinker)) continue;
    found.push((at % cols) - cols / 2, Math.floor(at / cols) - rows / 2);
  }
  cellsOf.set(cells, (places = found));
  return places;
}

/** How far each is moved aside, px across and down, one after the other. */
export function asides(
  vehicles: readonly Beside[],
  [w, h]: readonly [number, number],
): Float64Array {
  const by = new Float64Array(vehicles.length * 2);
  for (let i = 0; i < vehicles.length; i++) {
    const a = vehicles[i]!;
    const ax = a.x + (a.stamp.cols * w) / 2,
      ay = a.y + (a.stamp.rows * h) / 2;
    for (let j = i + 1; j < vehicles.length; j++) {
      const b = vehicles[j]!;
      const dx = b.x + (b.stamp.cols * w) / 2 - ax,
        dy = b.y + (b.stamp.rows * h) / 2 - ay;
      const reach = a.reach + b.reach;
      // Nearly all are nowhere near each other.
      if (Math.abs(dx) > reach + 3 * w || Math.abs(dy) > reach + 3 * h) continue;
      if (a.stands && b.stands) continue;
      const same = a.way[0] * b.way[0] + a.way[1] * b.way[1];
      if (Math.abs(same) < BESIDE.along) continue;
      const turned = Math.sign(same);
      let tx = a.way[0] + b.way[0] * turned,
        ty = a.way[1] + b.way[1] * turned;
      const long = Math.hypot(tx, ty);
      [tx, ty] = [tx / long, ty / long];
      // One isn't beside the other before their ends have met.
      if (Math.abs(dx * tx + dy * ty) >= reach) continue;
      const side = Math.sign(dy * tx - dx * ty) || 1;
      // Across their way, from the first to the second; and how much of that a character takes.
      const [nx, ny] = [-ty * side, tx * side];
      const across = Math.abs(nx) * w + Math.abs(ny) * h;
      if (dx * nx + dy * ny < BESIDE.off * across) continue;
      // As they will be in a moment, and were: they take their time to part (drawings/agents.ts).
      const soon = BESIDE.soon * (Math.abs(tx) * w + Math.abs(ty) * h);
      const [first, second] = [placesOf(a.stamp), placesOf(b.stamp)];
      let apart = 0;
      for (let by = -soon; by <= soon; by += soon)
        apart = Math.max(apart, partingOf(first, second, [dx + by * tx, dy + by * ty], [nx, ny], [w, h], BESIDE.most * across)); // prettier-ignore
      if (!apart) continue;
      const share = a.stands ? 0 : b.stands ? 1 : 0.5;
      by[i * 2]! -= nx * apart * share;
      by[i * 2 + 1]! -= ny * apart * share;
      by[j * 2]! += nx * apart * (1 - share);
      by[j * 2 + 1]! += ny * apart * (1 - share);
    }
  }
  // Between two others it goes no further than beside one.
  for (let i = 0; i < by.length; i += 2) {
    const far = Math.hypot(by[i]!, by[i + 1]!),
      [x, y] = vehicles[i / 2]!.way;
    const most = BESIDE.most * (Math.abs(y) * w + Math.abs(x) * h);
    if (far <= most) continue;
    by[i]! *= most / far;
    by[i + 1]! *= most / far;
  }
  return by;
}

/** How far someone on foot is drawn from where they are for the vehicles beside them, px across and down. */
export function stepOut(
  one: Pick<Beside, 'stamp' | 'x' | 'y'>,
  vehicles: readonly Beside[],
  [w, h]: readonly [number, number],
): readonly [number, number] {
  const own = placesOf(one.stamp),
    x = one.x + (one.stamp.cols * w) / 2,
    y = one.y + (one.stamp.rows * h) / 2;
  let [ox, oy] = [0, 0];
  // Out from under one they may be under the next.
  for (let again = 0; again < 2; again++)
    for (const { stamp, way, reach, ...at } of vehicles) {
      const dx = x + ox - at.x - (stamp.cols * w) / 2,
        dy = y + oy - at.y - (stamp.rows * h) / 2;
      if (Math.abs(dx) > reach + 3 * w || Math.abs(dy) > reach + 3 * h) continue;
      const [tx, ty] = way,
        along = dx * tx + dy * ty,
        // Off its side, or off its end where they are past that.
        turned = (Math.abs(along) > reach ? along : dy * tx - dx * ty) < 0 ? -1 : 1;
      const [nx, ny] = Math.abs(along) > reach ? [tx * turned, ty * turned] : [-ty * turned, tx * turned]; // prettier-ignore
      const most = BESIDE.afoot * (Math.abs(nx) * w + Math.abs(ny) * h);
      const by = partingOf(placesOf(stamp), own, [dx, dy], [nx, ny], [w, h], most);
      ox += nx * by;
      oy += ny * by;
    }
  return [ox, oy];
}

/** How far the second goes the way `n` until none of its characters is on one of the first's, but no more than `most`. */
function partingOf(
  first: readonly number[],
  second: readonly number[],
  [dx, dy]: readonly [number, number],
  [nx, ny]: readonly [number, number],
  [w, h]: readonly [number, number],
  most: number,
): number {
  let apart = 0;
  for (let again = 0; again < 4; again++) {
    let more = 0;
    for (let a = 0; a < first.length; a += 2)
      for (let b = 0; b < second.length; b += 2) {
        const x = dx + (second[b]! - first[a]!) * w + nx * apart,
          y = dy + (second[b + 1]! - first[a + 1]!) * h + ny * apart;
        if (Math.abs(x) >= w - 0.01 || Math.abs(y) >= h - 0.01) continue;
        const out = Math.min(
          nx ? (Math.sign(nx) * w - x) / nx : Infinity,
          ny ? (Math.sign(ny) * h - y) / ny : Infinity,
        );
        if (out > more) more = out;
      }
    if (!more) break;
    if ((apart += more) >= most * BESIDE.gives) return 0;
  }
  return Math.min(apart, (most * (BESIDE.gives - apart / most)) / (BESIDE.gives - 1));
}
