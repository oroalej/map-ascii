/**
 * The streams in a mountain's ravines (`<city>.hills.json`, DATA.md §2): where water runs together by
 * the elevation model alone, for the many that no map has. From where enough of the mountain drains
 * into one it runs down to its foot, or into a creek or river that is mapped, which has the rest.
 */
import { packStream, STREAM_STEP, type BBox, type LngLat, type Stream } from '@atlas/shared';
import { localFrame, simplifyLine } from './geo';
import type { Heights } from './runoff-heights';
import { drained } from './valleys';

export const STREAMS = {
  /** What has to drain into one, m²: what a ravine of some 550 m by 550 m gathers, which has water all year in such rain. */
  drains: 300_000,
  /** So near a mapped one it is that, m: the model's bed lies that far off the real one. */
  mapped: 90,
  /** Half as wide as it is where a square kilometer drains into it, m, and at least and at most. */
  half: 1.5,
  least: 0.8,
  most: 3.5,
  /** Fewer cells than this are none. */
  short: 5,
  /** How far its points may be moved to have fewer of them, m. */
  stray: 11,
} as const;

/** `heights` should reach past `bounds`, up to where the water comes from; `mapped` are the lines of the waterways that are known. */
export function streamsOf(
  heights: Heights,
  bounds: BBox,
  least: number,
  mapped: readonly (readonly LngLat[])[],
): Stream[] {
  const { values, across, down, west, north, step } = heights;
  const frame = localFrame([(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]);
  const place = (cell: number): LngLat => [
    west + (cell % across) * step[0],
    north - Math.floor(cell / across) * step[1],
  ];
  const [ox, oy] = frame.toMeters(place(0)),
    [ex, ey] = frame.toMeters(place(across + 1));
  const cell = Math.abs((ex - ox) * (ey - oy));
  const wide = Math.abs(ex - ox);

  // All cells within reach of a mapped one.
  const known = new Uint8Array(values.length);
  const reach = Math.ceil(STREAMS.mapped / wide);
  for (const line of mapped)
    line.forEach((to, i) => {
      const from = line[Math.max(0, i - 1)]!;
      const [[ax, ay], [bx, by]] = [frame.toMeters(from), frame.toMeters(to)];
      const looks = Math.ceil(Math.hypot(bx - ax, by - ay) / (wide / 2)) || 1;
      for (let look = 0; look <= looks; look++) {
        const at = (k: 0 | 1) => from[k] + ((to[k] - from[k]) * look) / looks;
        const [x, y] = [Math.round((at(0) - west) / step[0]), Math.round((north - at(1)) / step[1])]; // prettier-ignore
        for (let row = Math.max(0, y - reach); row <= Math.min(down - 1, y + reach); row++)
          for (let col = Math.max(0, x - reach); col <= Math.min(across - 1, x + reach); col++)
            if (Math.hypot(col - x, row - y) * wide <= STREAMS.mapped)
              known[row * across + col] = 1;
      }
    });

  const { next, order } = drained(heights);
  const area = new Float64Array(values.length).fill(cell);
  for (let i = order.length - 1; i >= 0; i--)
    if (next[order[i]!]! >= 0) area[next[order[i]!]!]! += area[order[i]!]!;
  /** Whether it has come to a mapped one: from there on that has its water. */
  const met = known;
  for (let i = order.length - 1; i >= 0; i--)
    if (met[order[i]!] && area[order[i]!]! >= STREAMS.drains && next[order[i]!]! >= 0)
      met[next[order[i]!]!] = 1;
  const is = (at: number) =>
    at >= 0 && area[at]! >= STREAMS.drains && values[at]! >= least && !met[at];
  const into = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) if (is(i) && next[i]! >= 0) into[next[i]!]!++;

  const inside = ([lng, lat]: LngLat) =>
    lng >= bounds[0] && lng <= bounds[2] && lat >= bounds[1] && lat <= bounds[3];
  const streams: Stream[] = [];
  for (let start = 0; start < values.length; start++) {
    if (!is(start) || into[start] === 1) continue;
    const cells = [start];
    let at = next[start]!;
    // On into the one it joins, mapped or not.
    while (at >= 0) {
      cells.push(at);
      if (!is(at) || into[at] !== 1) break;
      at = next[at]!;
    }
    const spots = cells.map(place).filter(inside);
    if (spots.length < STREAMS.short) continue;
    // Off the grid's own directions, but for its ends, which others share.
    const smooth = spots.map((spot, i) => {
      const some = i && i < spots.length - 1 ? spots.slice(i - 1, i + 2) : [spot];
      return [0, 1].map((k) => some.reduce((sum, p) => sum + p[k]!, 0) / some.length) as LngLat;
    });
    const line = simplifyLine(smooth, STREAMS.stray).map(
      (spot) => spot.map((v, k) => Math.round((v - bounds[k as 0 | 1]) / STREAM_STEP)) as LngLat,
    );
    const { half, least: thin, most } = STREAMS;
    const drains = area[cells[cells.length >> 1]!]! / 1e6;
    streams.push({
      line: packStream(line),
      half: Math.round(10 * Math.min(most, Math.max(thin, half * Math.sqrt(drains)))),
    });
  }
  return streams;
}
