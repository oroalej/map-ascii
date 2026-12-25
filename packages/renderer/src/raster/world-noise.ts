/** Smooth noise that is the same in every tile (raster/banks.ts, raster/bank-kinds.ts). */
import { cellHash } from '../glyphs/select';

/** Smooth noise over the world, −1 to 1, by whole numbers of its own lattice. */
export function noise(x: number, y: number, seed: number): number {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const at = (dx: number, dy: number) =>
    (cellHash(ix + dx, (iy + dy) ^ seed) & 0xffff) / 0x7fff - 1;
  const [u, v] = [x - ix, y - iy].map((t) => t * t * (3 - 2 * t)) as [number, number];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(at(0, 0), at(1, 0), u), mix(at(0, 1), at(1, 1), u), v);
}
