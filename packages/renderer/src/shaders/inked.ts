/** Whether a character is a shadow's own (drawings/clouds.ts, leaf-shadows.ts, lamp-shadows.ts): in the light that falls on it there is none left of it. */
export const inkedGlsl = /* glsl */ `
bool inked(vec3 color) { return color.b < 0.4 && color.b > 1.45 * color.r && color.b > 1.3 * color.g; }`;
