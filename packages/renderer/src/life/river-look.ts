/**
 * What the map draws a river with: the parts it has, its color through the year (life/year.ts
 * `YearNow.river`) and when it keeps to its mapped banks. Apart from river-level.ts, which only what
 * moves asks, so that the startup download goes without the lookup.
 */

/**
 * How high the rivers stand while something plays. The boats of a river procession, and those of a
 * story of another year, go by the banks on the map, so the water does as well until it is over.
 */
export const riverWhile = (river: number, event: string | undefined, story: boolean): number =>
  story || event === 'fluvial' ? 0 : river;

/**
 * How far a river moves, of the whole way up or down, before the cells are drawn again while it does:
 * its edge has then gone a meter or two, less than a character.
 */
export const RIVER_STEP = 1 / 24;

/**
 * What a cell of a river is, in the variant byte of `water_area` and `water_river` (0 is any other
 * water) but for the bed, which has a class of its own: mapped water, land that high water covers,
 * and one mapped only as a line.
 */
export const RiverPart = { water: 1, flood: 2, bed: 3, brook: 4 } as const;
/** How far from the water the bed is as dry as it gets, m; and how much of a line is gravel then. */
export const BED_RISE_M = 8;
export const BROOK_GRAVEL = 0.4;

/**
 * The color some of a river's water takes, and how much of it: brown with silt in the rains, clearer
 * and a little green when it is low. The rest stays blue, so that it is still water from far out.
 */
export function riverTone(
  river: number,
): [red: number, green: number, blue: number, share: number] {
  const murk = Math.min(1, Math.max(0, (river - 0.15) / 0.75));
  return river < 0 ? [0.3, 0.85, 0.72, -0.45 * river] : [0.84, 0.62, 0.38, 0.45 * murk];
}
/** Whether that color is in this character: it drifts in streaks. After `cellHashGlsl`. */
export const siltGlsl = /* glsl */ `
bool silty(ivec2 site, float share) {
  int row = site.y & 4095;
  float dice = float(cellHash(ivec2((site.x + 5 * (row & 3)) >> 3 & 4095, row >> 1)) & 255u) / 255.0;
  return 0.75 * dice + 0.25 * float(cellHash(ivec2(site.x >> 1 & 4095, row)) & 255u) / 255.0 < share;
}
`;
