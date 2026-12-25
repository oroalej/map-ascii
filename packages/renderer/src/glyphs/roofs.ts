/**
 * What the cell pass (shaders/cell.ts) keeps of a pitched roof at each sample, for its drawing
 * (shaders/drawings/roofs.ts). In the attributes' alpha, 0 for a flat one: whether it is pitched, on
 * which end of the ridge the sample is, and how steep its ends are to its sides, 0 for a gable. Beside
 * the class: how far across from the ridge, and past the hip it is, as the square root of a share of
 * the half width, so that lines are exact close by; and that half width, up to `ROOF_HALF` m.
 */
export const RoofBit = { pitched: 128, front: 64, scale: 63 } as const;
export const ROOF_HALF = 63.75;
/** A roof's half width goes into the vertex buffer in steps of 1 / this m. */
export const ROOF_REACH = 8;

/**
 * Ground surfaces on the fine cell steps (shaders/glyph.ts `groundTexture`): paving shows slab
 * joints `slab` m apart (never closer than `minDots` dots) at `jointLight`, and carriageways an
 * asphalt grain, `grain` of their dots at `grainLight`.
 */
export const GROUND_TEXTURE = {
  slab: 1.2,
  minDots: 4,
  jointLight: 0.82,
  grain: 0.06,
  grainLight: 0.84,
} as const;
