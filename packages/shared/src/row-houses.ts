/**
 * Parts a row of houses that a map has as one long building into its houses. The pipeline and every
 * tile that holds a piece of the row do it by themselves and have to come to the same houses, so it
 * goes by the row's whole outline and nothing else.
 */
import type { LngLat } from './schemas';

type Point = { x: number; y: number };

/** How deep a house is, m: from here on a row is two or more of them, back to back. */
const DEEP = 9.5;
/** What a slanted end leaves over is no house if it is smaller than this, m². */
const LEAST = 14;
const METERS_PER_DEGREE = 111_320;

/** What of an outline lies beyond a line: where `nx·x + ny·y` is no less than `limit`. */
function beyond(ring: readonly Point[], nx: number, ny: number, limit: number): Point[] {
  const out: Point[] = [];
  ring.forEach((b, i) => {
    const a = ring[(i || ring.length) - 1]!;
    const [from, to] = [nx * a.x + ny * a.y - limit, nx * b.x + ny * b.y - limit];
    if (from >= 0 !== to >= 0) {
      const t = from / (from - to);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    if (to >= 0) out.push(b);
  });
  return out;
}
const areaOf = (ring: readonly Point[]) =>
  Math.abs(ring.reduce((sum, b, i) => { const a = ring[(i || ring.length) - 1]!; return sum + a.x * b.y - b.x * a.y; }, 0)) / 2; // prettier-ignore

/**
 * The outlines of a row's houses, closed. `ring` is the row's own, open, as `unpackRing` gives it, and
 * `long` is how long a house is along the row, m.
 */
export function rowHouses(ring: readonly LngLat[], long: number): LngLat[][] {
  const [lng0, lat0] = ring[0]!;
  const across = METERS_PER_DEGREE * Math.cos((lat0 * Math.PI) / 180);
  const own = ring.map(([lng, lat]) => ({ x: (lng - lng0) * across, y: (lat - lat0) * METERS_PER_DEGREE })); // prettier-ignore
  // Along its longest wall.
  let [ux, uy, longest] = [1, 0, 0];
  own.forEach((b, i) => {
    const a = own[(i || own.length) - 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > longest + 1e-3) [ux, uy, longest] = [(b.x - a.x) / length, (b.y - a.y) / length, length]; // prettier-ignore
  });
  const range = (of: readonly Point[], nx: number, ny: number) => {
    const all = of.map(({ x, y }) => nx * x + ny * y);
    return [Math.min(...all), Math.max(...all)] as const;
  };
  const [start, end] = range(own, ux, uy);
  const count = Math.max(1, Math.round((end - start) / long));
  const step = (end - start) / count;
  const houses: Point[][] = [];
  for (let i = 0; i < count; i++) {
    const slab = beyond(beyond(own, ux, uy, start + i * step), -ux, -uy, -(start + (i + 1) * step));
    if (slab.length < 3) continue;
    const [front, back] = range(slab, -uy, ux);
    const deep = Math.max(1, Math.round((back - front) / DEEP - 1e-6));
    for (let k = 0; k < deep; k++) {
      const [from, to] = [k, k + 1].map((part) => front + ((back - front) * part) / deep);
      const house = beyond(beyond(slab, -uy, ux, from!), uy, -ux, -to!);
      if (house.length > 2 && areaOf(house) >= LEAST) houses.push(house);
    }
  }
  return houses.map((house) => {
    const outline = house.map(({ x, y }): LngLat => [lng0 + x / across, lat0 + y / METERS_PER_DEGREE]); // prettier-ignore
    return [...outline, outline[0]!];
  });
}

/** An outline as a tile's property carries it, whole in each tile: millionths of a degree, one after the other. */
export const packRing = (ring: readonly LngLat[]): string => {
  let last = [0, 0];
  return ring
    .flatMap((at) => {
      const now = at.map((v) => Math.round(v * 1e6));
      const step = now.map((v, i) => v - last[i]!);
      last = now;
      return step;
    })
    .join(' ');
};
export const unpackRing = (packed: string): LngLat[] => {
  const steps = packed.split(' ').map(Number);
  let [lng, lat] = [0, 0];
  return Array.from({ length: steps.length >> 1 }, (_, i): LngLat => {
    lng += steps[2 * i]!;
    lat += steps[2 * i + 1]!;
    return [lng / 1e6, lat / 1e6];
  });
};
