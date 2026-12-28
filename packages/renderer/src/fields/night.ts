/**
 * How bright a crop is by night where no lamp shines (docs/SPEC.md "One rule for light and shadow at
 * night"), as a share of what its color would make of it. Some have a bright character in every cell,
 * and would be the brightest ground there is with nothing that lights them: they are brought down to
 * where grass, straw and bare earth are. By day, and in the light of a lamp, they are as they were.
 */
import { OPEN_LOOKS, type OpenLook } from '@atlas/shared';
import { float } from '../shaders/float';
import { Look } from './farms';
import { HEDGE_KIND } from './hedges';

/** On the farms, and on the large fields (grounds/open/), which have more characters to the same crop. */
export const NIGHT = {
  farms: {
    [Look.gold]: 0.6,
    [Look.corn]: 0.57,
    [Look.tassels]: 0.42,
    [Look.cane]: 0.66,
    [Look.plumes]: 0.6,
    [Look.trash]: 0.85,
    [Look.cassava]: 0.5,
    [Look.camote]: 0.5,
    [Look.abaca]: 0.5,
    [Look.stalks]: 0.8,
    [Look.coconut]: 0.7,
    [Look.beds]: 0.48,
    // Its leaves and its pink flowers.
    [HEDGE_KIND]: 0.6,
  } as Readonly<Partial<Record<Look | typeof HEDGE_KIND, number>>>,
  open: { lush: 0.58, ripe: 0.55, corn: 0.55, tassels: 0.42, golden: 0.62 } as Readonly<
    Partial<Record<OpenLook, number>>
  >,
} as const;
/** From how much light on it is a lamp's, and where it is all of that; the least they get is 0.22 (./shader.ts). */
const LIT = [0.4, 1] as const;
/** These come up out of bare earth, which is dark enough. So far along they are as dense as they get. */
const DENSE = 0.5;
const GROWS = {
  farms: [Look.corn, Look.cane, Look.cassava, Look.camote],
  open: [OPEN_LOOKS.indexOf('corn')],
} as const;

const numbered = (of: keyof typeof NIGHT): [look: number, share: number][] =>
  of === 'farms'
    ? Object.entries(NIGHT.farms).map(([look, share]) => [Number(look), share])
    : Object.entries(NIGHT.open).map(([look, share]) => [OPEN_LOOKS.indexOf(look as OpenLook), share]); // prettier-ignore

/** `nightOf`: that share, of a look so far along (0-1), `lit` by a lamp so much (0-1); and `u_day`, the daylight. */
export const nightGlsl = (
  of: keyof typeof NIGHT,
) => /* glsl */ `uniform float u_day;           // 0-1: how much of the day's light there is
float nightOf(int look, float along, float lit) {
  float share = 1.0;
  ${numbered(of)
    .map(([look, share]) => `if (look == ${look}) share = ${float(share)};`)
    .join('\n  ')}
  if (${GROWS[of].map((look) => `look == ${look}`).join(' || ')}) share = mix(1.0, share, min(1.0, along / ${float(DENSE)}));
  return mix(share, 1.0, max(u_day, lit));
}
// How much of a lamp there is in the light that the farms' crops are in.
float lampOn(float light) { return smoothstep(${LIT.map(float).join(', ')}, light); }
`;
