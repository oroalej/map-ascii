/**
 * Puddles on streets and paving (SPEC.md §4): hollows in the ground, always the same ones, that fill
 * as the streets get wet (rain.ts) and dry from their edges, the deepest last. They are laid out in
 * meters on the ground, so they stay put however the map is moved or zoomed.
 */
import { utilitySeed } from '@atlas/shared';
import { SKY, skyNoise, type Meters } from './sky';

const cells = (meters: number) => Math.round(SKY.wrap / meters);
export const PUDDLES = {
  /** Lattice cells in the sky's wrap: hollows some 6 m across, and what makes their rims uneven. */
  hollows: cells(6),
  rims: cells(2.2),
  /** How much of the depth is the hollow's; the rest is the rim's. */
  share: 0.65,
  /** How deep a hollow is to hold the first water, and when the streets are soaked. */
  first: 0.95,
  soaked: 0.64,
  /** How much deeper the ground is right at a kerb, up to a meter away. */
  kerb: 0.08,
  hollow: utilitySeed('puddle:hollow'),
  rim: utilitySeed('puddle:rim'),
} as const;

/** How deep a hollow the ground has here, 0–1: seldom far from its middle. */
export const hollowAt = (at: Meters): number =>
  skyNoise(at, PUDDLES.hollows, PUDDLES.hollow) * PUDDLES.share +
  skyNoise(at, PUDDLES.rims, PUDDLES.rim) * (1 - PUDDLES.share);

/** How deep the water stands `kerb` meters from a kerb on streets this `wet`: dry from 0 down. */
export function puddleAt(at: Meters, kerb: number, wet: number): number {
  const { hollows, rims, share, first, soaked } = PUDDLES;
  // They shrink slowly at first, and the last of them soon.
  const depth =
    skyNoise(at, hollows, PUDDLES.hollow) * share +
    PUDDLES.kerb * Math.max(0, 1 - Math.max(0, kerb)) -
    (first + (soaked - first) * wet * (2 - wet));
  // Where even the highest rim would leave it dry, which is most of the ground, that is enough to know.
  const most = 1 - share;
  return depth + most <= 0 ? depth + most : depth + skyNoise(at, rims, PUDDLES.rim) * most;
}

/** Needs `skyNoiseGlsl` before it. */
export const puddleGlsl = /* glsl */ `
float hollowAt(vec2 meters) {
  return mix(skyNoise(meters, ${PUDDLES.rims}, ${PUDDLES.rim}u), skyNoise(meters, ${PUDDLES.hollows}, ${PUDDLES.hollow}u), ${PUDDLES.share});
}
// How deep the water stands in such a hollow this far from a kerb, m, on streets this wet, and dry from 0 down.
float puddleIn(float hollow, float kerb, float wet) {
  return hollow + ${PUDDLES.kerb} * (1.0 - clamp(kerb, 0.0, 1.0)) - mix(${PUDDLES.first}, ${PUDDLES.soaked}, wet * (2.0 - wet));
}
float puddleAt(vec2 meters, float kerb, float wet) { return puddleIn(hollowAt(meters), kerb, wet); }
`;
