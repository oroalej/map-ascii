/** `cellHash` from `glyphs/select.ts` in GLSL: a 32-bit hash of a world cell. */
export const cellHashGlsl = /* glsl */ `uint cellHash(ivec2 c) {
  uvec2 p = uvec2(c);
  uint h = (p.x * 0x8da6b343u) ^ (p.y * 0xd8163841u);
  h ^= h >> 13u;
  h *= 0x5bd1e995u;
  h ^= h >> 15u;
  return h;
}
// The hashes of a noise cell's four corners at once, as 0-1: x and y hold their coordinates. One
// vector hash costs a shader compiler a quarter of four calls.
vec4 cornerHash(ivec4 x, ivec4 y) {
  uvec4 h = (uvec4(x) * 0x8da6b343u) ^ (uvec4(y) * 0xd8163841u);
  h ^= h >> 13u;
  h *= 0x5bd1e995u;
  h ^= h >> 15u;
  return vec4(h >> 8u) / 16777216.0;
}`;
