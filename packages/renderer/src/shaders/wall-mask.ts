import { Dir } from '../glyphs/select';

/**
 * Shared GLSL twin of glyphs/select.ts wallMask. A 5x5 neighborhood is one int, a bit per cell in
 * rows of five (12 is its center): integers cost ANGLE D3D11's compiler far less than arrays.
 */
export const wallJoinGlsl = /* glsl */ `
// The N/E/S/W join bits of cell i of a 5x5 set of "outside" cells, or -1 with none around it.
int joinMask(int outside, int i) {
  // The 3x3 around i: 1 NW, 2 N, 4 NE, 32 W, 128 E, 1024 SW, 2048 S, 4096 SE.
  int o = outside >> (i - 6);
  if ((o & 7335) == 0) return -1;
  return ((o & 2) == 0 && (o & 165) != 0 ? ${Dir.N} : 0)
    | ((o & 128) == 0 && (o & 6150) != 0 ? ${Dir.E} : 0)
    | ((o & 2048) == 0 && (o & 5280) != 0 ? ${Dir.S} : 0)
    | ((o & 32) == 0 && (o & 3075) != 0 ? ${Dir.W} : 0);
}
`;
