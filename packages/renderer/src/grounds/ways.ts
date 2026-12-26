/** Places, ways and lines on the ground, in m east and south, as whoever is on these grounds goes by them. */
import type { Spot } from '../fields/land';

export const minus = (a: Spot, b: Spot): [number, number] => [a[0] - b[0], a[1] - b[1]];
/** So far along `way` from a place and to its right, m, as the map lies. */
export const off = ([x, y]: Spot, [u, v]: Spot, along: number, right = 0): [number, number] => [
  x + u * along - v * right,
  y + v * along + u * right,
];
export function unit([x, y]: Spot): [number, number] {
  const long = Math.hypot(x, y) || 1;
  return [x / long, y / long];
}
/** How far along a line each of its corners is, m. */
export const lengthsOf = (line: readonly Spot[]) => {
  const far = new Float64Array(line.length);
  for (let i = 1; i < line.length; i++) far[i] = far[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]); // prettier-ignore
  return far;
};
/** Where one is so far along a line, and which way it goes there. */
export function alongLine(line: readonly Spot[], far: Float64Array, at: number): { at: Spot; way: Spot } {
  let [low, high] = [1, line.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (far[middle]! < at) low = middle + 1;
    else high = middle;
  }
  const [a, b] = [line[low - 1]!, line[low]!];
  const long = far[low]! - far[low - 1]! || 1;
  const t = Math.max(0, Math.min(1, (at - far[low - 1]!) / long));
  return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], way: unit(minus(b, a)) };
} // prettier-ignore

/** A way turned toward another, no farther than that, radians. */
export function turned(from: Spot, to: Spot, most: number): Spot {
  const now = Math.atan2(from[1], from[0]);
  const by = Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
  const way = now + Math.max(-most, Math.min(most, by));
  return [Math.cos(way), Math.sin(way)];
}
