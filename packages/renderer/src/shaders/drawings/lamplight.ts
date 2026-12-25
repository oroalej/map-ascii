/**
 * What color the lamps of a place are (SPEC.md §4 "Time of day"): cool white tubes downtown, warm
 * windows in an estate, and few and dim ones in the old neighborhoods. An impression by what kind of
 * quarter it is (packages/shared/src/quarters.ts), not survey data. Where nobody knows, as in a past
 * year, all is as in the country.
 */
import { QUARTER_NAMES, type Quarter } from '@atlas/shared';
import { asVec3 } from '../drawings';
import { float } from '../float';

type Color = readonly [number, number, number];
type Lamps = {
  /** The light of most windows and of a few others, and how many of eight those are. */
  most: Color;
  some: Color;
  few: number;
  /** Inside a shop, up close; from afar the color of few lamps, and of many. */
  shop: Color;
  quiet: Color;
  busy: Color;
};
export const LAMPLIGHT: Readonly<Record<Quarter, Lamps>> = {
  country: { most: [1, 0.78, 0.36], some: [1, 0.78, 0.36], few: 0, shop: [1, 0.82, 0.5], quiet: [1, 0.58, 0.22], busy: [1, 0.87, 0.6] }, // prettier-ignore
  town: { most: [0.74, 0.46, 0.17], some: [0.5, 0.62, 0.66], few: 1, shop: [0.9, 0.64, 0.32], quiet: [0.72, 0.39, 0.14], busy: [0.86, 0.62, 0.34] }, // prettier-ignore
  center: { most: [0.82, 0.93, 1], some: [1, 0.86, 0.6], few: 2, shop: [0.86, 0.95, 1], quiet: [0.72, 0.8, 0.86], busy: [0.86, 0.95, 1] }, // prettier-ignore
  waterside: { most: [0.68, 0.39, 0.14], some: [0.5, 0.62, 0.66], few: 1, shop: [0.84, 0.58, 0.28], quiet: [0.66, 0.34, 0.12], busy: [0.8, 0.55, 0.3] }, // prettier-ignore
  estate: { most: [1, 0.8, 0.42], some: [1, 0.92, 0.72], few: 2, shop: [1, 0.82, 0.5], quiet: [1, 0.66, 0.28], busy: [1, 0.84, 0.5] }, // prettier-ignore
};
/** The light an open shop throws on the ground before it, by the two bits beside its state (`shopTint`). */
export const SHOP_POOLS: readonly Color[] = [[1, 0.74, 0.42], [0.74, 0.9, 1], [0.66, 0.42, 0.2]]; // prettier-ignore
/** Which of those a shop there has. */
export const shopTint = (quarter: Quarter): number =>
  quarter === 'center' ? 1 : quarter === 'town' || quarter === 'waterside' ? 2 : 0;
export const shopPoolGlsl = /* glsl */ `
vec3 shopPool(int light) {
  int tint = light >> 6 & 3;
  return tint == 1 ? ${asVec3(SHOP_POOLS[1]!)} : tint == 2 ? ${asVec3(SHOP_POOLS[2]!)} : ${asVec3(SHOP_POOLS[0]!)};
}
`;

/** How far lamps of one kind stray into the next quarter, m, one by one: its edge doesn't show. */
const STRAYS = 30;
/** Which quarter a lamp goes by: each has dice of its own. Needs `u_perMeter`. */
export const lampQuarterGlsl = /* glsl */ `
uniform sampler2D u_quarters;  // which kind of quarter, a texel to a cell of the city's grid
uniform vec4 u_quarterPlace;   // its corner on the canvas, px, and one over its size: 0 where nobody knows
int lampQuarter(vec2 at, uint dice) {
  vec2 stray = vec2(dice & 255u, dice >> 8u & 255u) / 255.0 - 0.5;
  vec2 uv = (at + stray * ${float(2 * STRAYS)} * u_perMeter - u_quarterPlace.xy) * u_quarterPlace.zw;
  return u_quarterPlace.z == 0.0 || clamp(uv, 0.0, 1.0) != uv ? 0 : int(textureLod(u_quarters, uv, 0.0).r * 255.0 + 0.5);
}
`;

const table = (name: string, of: (lamps: Lamps) => Color) =>
  `const vec3 ${name}[${QUARTER_NAMES.length}] = vec3[${QUARTER_NAMES.length}](${QUARTER_NAMES.map((quarter) => asVec3(of(LAMPLIGHT[quarter]))).join(', ')});`;
/** The lamp of a room, by its dice and the quarter its house is in. */
export const roomLampGlsl = /* glsl */ `
${table('LAMPS', ({ most }) => most)}
${table('OTHER_LAMPS', ({ some }) => some)}
const int OTHERS[${QUARTER_NAMES.length}] = int[${QUARTER_NAMES.length}](${QUARTER_NAMES.map((quarter) => LAMPLIGHT[quarter].few).join(', ')});
vec3 roomLamp(int quarter, uint room) {
  return int(room >> 21u & 7u) < OTHERS[quarter] ? OTHER_LAMPS[quarter] : LAMPS[quarter];
}
`;
export const shopLampGlsl = table('SHOP_LAMPS', ({ shop }) => shop);
export const farLampGlsl = `${table('QUIET', ({ quiet }) => quiet)}\n${table('BUSY', ({ busy }) => busy)}`;
