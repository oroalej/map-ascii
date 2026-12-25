/** Made-up waves of a boat, for the tests of what floats: even ones, all the same way. */
import { metersTo } from './frog-testing';
import type { Heave, WildScene } from './scene';

/** From crest to crest, m, how fast they travel, m/s, and how far the highest move anything, m. */
export const WAVES = { long: 2.8, pace: 1.4, far: 0.5 } as const;

/** Where between two crests a place is, in turns: a crest at each whole one, and more of them ahead. */
export const turnAt = (east: number, south: number, clock: number, eighths: number) => {
  const way = (eighths * Math.PI) / 4;
  return (east * Math.cos(way) + south * Math.sin(way) - WAVES.pace * clock) / WAVES.long;
};
/** What they do so many m east and south, `size` high; `eighths` of a turn from the east to the south. */
export function heaveAt(
  east: number,
  south: number,
  clock: number,
  size: number,
  eighths: number,
): Heave | undefined {
  if (!size) return undefined;
  const way = (eighths * Math.PI) / 4;
  const by = WAVES.far * size * Math.sin(2 * Math.PI * turnAt(east, south, clock, eighths));
  return { east: by * Math.cos(way), south: by * Math.sin(way), size };
}
/** The same as a scene has them. */
export const heavesAt =
  (clock: number, size: number, eighths: number): NonNullable<WildScene['heaves']> =>
  (at) =>
    heaveAt(...metersTo(at), clock, size, eighths);
