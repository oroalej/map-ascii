/**
 * Whole numbers in a tile's buffers (gpu.ts), which the GPU hands to a shader as a share of the
 * greatest there is, and the shader makes whole again. They could be handed over as they are, but on
 * Windows ANGLE compiles a vertex shader for floats alone, and all of it a second time, with the page
 * standing still, at the first draw that gives it bare shorts or bytes: a tenth of a second or two
 * for each. A share is a float to it. So **no `vertexAttribPointer` for a float may be of integers that
 * aren't normalized** (packed.test.ts).
 */

/** The greatest short, which a share is of. -32768 comes out as -32767, and no tile has either. */
export const MOST_SHORT = 32767;

export const packedGlsl = /* glsl */ `
vec4 shorts(vec4 shares) { return round(shares * ${MOST_SHORT}.0); }
vec4 bytes(vec4 shares) { return round(shares * 255.0); }
`;
