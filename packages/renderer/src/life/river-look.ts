/**
 * What the map draws a river with: the parts it has, its color through the year (life/year.ts
 * `YearNow.river`) and when it keeps to its mapped banks. Apart from river-level.ts, which only what
 * moves asks, so that the startup download goes without the lookup.
 */
import type { YearNow } from './year';

/**
 * How high the rivers stand while something plays. The boats of a river procession, and those of a
 * story of another year, go by the banks on the map, so the water does as well until it is over.
 */
export const riverWhile = (river: number, event: string | undefined, story: boolean): number =>
  story || event === 'fluvial' ? 0 : river;

/**
 * How much of the land beside a river is under water, 0–1 of the strip that is laid for it
 * (raster/banks.ts). At its fullest of the year, 1, it covers the first of `FLOOD_REACH` parts; rain
 * on the mountain (mountain/rain.ts) takes it on from there, up to `RAIN_LEVEL`.
 */
export const FLOOD_REACH = 3.5;
/** The level that rain on the mountain brings it to, whatever the month. */
export const RAIN_LEVEL = 2;
export const risen = (river: number): number =>
  Math.min(1, Math.max(0, river <= 1 ? river : 1 + (river - 1) * (FLOOD_REACH - 1)) / FLOOD_REACH);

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
/**
 * What a stretch of a river's bank is: a slope of grass, bare earth, stones, or the steep cut that the
 * water makes on the outer side of a bend (raster/bank-kinds.ts). A sample of a bank has it
 * (`BANK_KIND`), for the ground and for whatever else goes by the banks.
 */
export const BankKind = { grass: 0, earth: 1, stone: 2, cut: 3 } as const;
/** How wide the slope of each is from above, m, from the water's edge to where the land is flat. */
export const BANK_WIDE = [4.4, 3.6, 3.2, 2.2] as const;

/**
 * Numbers a sample of a bank: the bank itself, x and y; the water's edge at its lowest, and at its
 * highest; how much of a sandbar it is there, 0–1; 1 where no strip leads to it from the sample
 * before, at the start of a bank and in the tile's margin; and what the bank is there (`BankKind`).
 */
export const BANK_STRIDE = 9;
/** Where in a sample its kind is. */
export const BANK_KIND = 8;

/** How far from the water the bed is as dry as it gets, m; and how much of a line is gravel then. */
export const BED_RISE_M = 8;
export const BROOK_GRAVEL = 0.4;

/**
 * The color some of a river's water takes, and how much of it: brown with silt in the rains, clearer
 * and a little green when it is low. The rest stays blue, so that it is still water from far out. What
 * rain on the mountain washes down is browner still, and has its own way through it (silt/).
 */
export function riverTone(
  year: Pick<YearNow, 'river' | 'own'> = { river: 0 },
): [red: number, green: number, blue: number, share: number] {
  const { river: stands, own: river = stands } = year;
  if (river < 0) return [0.3, 0.85, 0.72, -0.45 * river];
  return [0.84, 0.62, 0.38, 0.45 * Math.min(1, Math.max(0, (river - 0.15) / 0.75))];
}
/** Whether that color is in this character: it drifts in streaks. After `cellHashGlsl`. */
export const siltGlsl = /* glsl */ `
bool silty(ivec2 site, float share) {
  int row = site.y & 4095;
  float dice = float(cellHash(ivec2((site.x + 5 * (row & 3)) >> 3 & 4095, row >> 1)) & 255u) / 255.0;
  return 0.75 * dice + 0.25 * float(cellHash(ivec2(site.x >> 1 & 4095, row)) & 255u) / 255.0 < share;
}
`;

/** The mud from the mountain, from thin to thick, and the foam where it meets clear water. */
const MUD = {
  thin: '0.92, 0.77, 0.5',
  thick: '0.93, 0.56, 0.28',
  foam: '1.0, 0.96, 0.86',
} as const;
/**
 * How muddy the water in this character is, 0 where none of it is, and whether foam lies on it, as
 * the rivers are drawn into a texture before the map is (silt/): only where there is a river is it to
 * be asked. `muddyUniforms` sets what it reads.
 */
export const muddyGlsl = /* glsl */ `
uniform sampler2D u_mud;
uniform bool u_muddy;
vec2 mudHere() { return u_muddy ? texelFetch(u_mud, ivec2(gl_FragCoord.xy), 0).rg : vec2(0.0); }
vec3 mudInk(vec2 mud) { return mud.g > 0.5 ? vec3(${MUD.foam}) : mix(vec3(${MUD.thin}), vec3(${MUD.thick}), mud.r); }
`;
/** `mud` is that texture, where there is any; without it any other will do, which is not read. */
export const muddyUniforms = (mud: WebGLTexture | undefined, other: WebGLTexture) => ({
  u_mud: mud ?? other,
  u_muddy: !!mud,
});
