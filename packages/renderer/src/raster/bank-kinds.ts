/**
 * What a river's banks are made of (`BankKind`), a sample at a time: the water cuts the outer side of a
 * bend steep and lays its soil down along the inner one, and in between grass, bare earth and stones
 * take turns, in stretches of some tens of meters. No map says which is where: it is an impression, by
 * the bends the river has and a field of noise, the same in every tile.
 */
import { BankKind } from '../life/river-look';
import { noise } from './world-noise';

export const KINDS = {
  /** How large the patches are, m, and the smaller ones within them. */
  field: 85,
  within: 31,
  /** From how sharp a bend on, −1 to 1, its outer side is cut, and its inner one lies flat. */
  outer: -0.32,
  inner: 0.45,
} as const;

/** `bend`: 1 on the inner side of a sharp bend, −1 on its outer one; `x` and `y`: across the world, m. */
export function bankKind(bend: number, x: number, y: number): number {
  const field = (seed: number) =>
    0.8 * noise(x / KINDS.field, y / KINDS.field, seed) +
    0.4 * noise(x / KINDS.within, y / KINDS.within, seed + 2);
  const lush = field(0x17);
  if (bend < KINDS.outer + 0.25 * lush) return BankKind.cut;
  if (bend > KINDS.inner) return lush > 0.1 ? BankKind.grass : BankKind.earth;
  if (field(0xc3) > 0.32) return BankKind.stone;
  return lush > -0.08 ? BankKind.grass : lush > -0.46 ? BankKind.earth : BankKind.cut;
}
