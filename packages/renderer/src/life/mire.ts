/**
 * The mud that the water leaves in the streets as it goes down (SPEC.md §4 "Storms"). It lies wherever
 * the water stood (life/flood.ts), thickest where that was deepest, and dries and goes from the time
 * the water has left it: the shaders and the legend work that out for a place from how high the water
 * stood at its highest and how long ago that was, which is all that is kept of it.
 */
import { FLOOD, stoodAt, type Lowland } from './flood';
import type { Meters } from './sky';

/** How high the water stood at its highest, 0-1, and for how long it has been going down, s. */
export type Mire = { peak: number; age: number };

export const MIRE = {
  /** How long the thickest mud lies once the water has left it, s. */
  lasts: 440,
  /** How much there is of that right by the water's edge, and how deep the water stood where it is all, m. */
  thin: 0.55,
  deep: 0.24,
  /** How much less of it there is beside the streets, and from how much on there is enough to be told. */
  beside: 0.32,
  shows: 0.3,
  /** How long it takes to dry pale, s. */
  dries: 170,
  /** Rain at its hardest washes it off so many times faster than it dries. */
  washes: 7,
  /** How deep it stood at most where its edge has left leaves and litter, m, and how long those lie, s. */
  tide: 0.07,
  litter: 620,
} as const;

/** How much deeper the water stands everywhere at its highest level than at none, m. */
const RISE = FLOOD.depth * (FLOOD.first - FLOOD.last);

/** `dt` seconds later, with the water as high as `level` and the rain as hard as `rain`; none once all is dry. */
export function stepMire(
  was: Mire | undefined,
  level: number,
  rain: number,
  dt: number,
): Mire | undefined {
  if (was && level < was.peak) {
    const mire = { peak: was.peak, age: was.age + dt * (1 + MIRE.washes * rain) };
    // The mud in the hollows goes last, or the litter where the water did not stand high.
    if (bareAt(RISE, mire) < MIRE.lasts || bareAt(MIRE.tide, mire) < MIRE.litter) return mire;
  }
  if (level <= 0) return undefined;
  return was?.peak === level && !was.age ? was : { peak: level, age: 0 };
}

/** For how long a place has been out of the water where that stood so deep at its highest, s. */
const bareAt = (stood: number, { peak, age }: Mire) =>
  Math.max(0, age - FLOOD.drain * Math.min(peak, stood / RISE));
/** How much mud lies where the water stood so deep at its highest, m: 1 at its thickest, none from 0 down. */
export function mireAt(stood: number, mire: Mire | undefined): number {
  if (!mire || stood <= 0) return 0;
  const thick = MIRE.thin + (1 - MIRE.thin) * Math.min(1, stood / MIRE.deep);
  return thick - bareAt(stood, mire) / MIRE.lasts;
}
/** Whether there is enough of it to be told at a place that the water has left, on a street or `beside` it. */
export const muddyAt = (
  at: Meters,
  beside: boolean,
  mire: Mire,
  lowlands: readonly Lowland[],
): boolean =>
  mireAt(stoodAt(at, mire.peak, lowlands) - (beside ? FLOOD.kerb : 0), mire) >
  MIRE.shows + (beside ? MIRE.beside : 0);

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${+n.toFixed(5)}`);
/** Needs `floodGlsl` before it. */
export const mireGlsl = /* glsl */ `
// How much mud lies where the water stood so deep at its highest, m, and for how long it has been out of it, s.
vec2 mireAt(float stood) {
  if (u_mire.x <= 0.0 || stood <= 0.0) return vec2(0.0);
  float bare = max(0.0, u_mire.y - ${float(FLOOD.drain)} * min(u_mire.x, stood / ${float(RISE)}));
  return vec2(mix(${float(MIRE.thin)}, 1.0, min(1.0, stood / ${float(MIRE.deep)})) - bare / ${float(MIRE.lasts)}, bare);
}
`;
