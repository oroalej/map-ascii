/**
 * How thick the woods are: in dense and thin patches with clearings between them, which keep to the
 * ground. Where their trees stand (shaders/woods.ts), what grows on their floor and how they look from
 * afar all go by it. Which patch is dense is illustrative: maps only have a wood's outline.
 */
import { patchAt, patchesGlsl, type Patches } from './patches';
import type { Meters } from './sky';
import type { YearNow } from './year';

/** Patches of about 110 m, 38 m and 14 m. */
const THICK: Patches = {
  seed: 'woods:thick',
  sizes: [
    { cells: 53, turn: [1, 1], weight: 0.35 },
    { cells: 97, turn: [2, 1], weight: 0.38 },
    { cells: 262, turn: [1, -2], weight: 0.27 },
  ],
  even: [0.26, 0.74],
};
/** A clearing is below the first; from the second on, no tree is missing. */
export const CLEARING = [0.1, 0.42] as const;

/** How thick a wood is at a place, 0-1, as even as dice. */
export const woodsAt = (at: Meters): number => patchAt(THICK, at);
/** The share of a wood's trees that stand there, 0-1. */
export function woodsStand(at: Meters): number {
  const t = Math.min(1, Math.max(0, (woodsAt(at) - CLEARING[0]) / (CLEARING[1] - CLEARING[0])));
  return t * t * (3 - 2 * t);
}

/** `woodsAt` and `woodsStand` of it, for shaders, after `skyNoiseGlsl` (sky.ts). */
export const woodsGlsl = /* glsl */ `${patchesGlsl('woodsAt', THICK)}
float woodsStand(float thick) { return smoothstep(${CLEARING.join(', ')}, thick); }
`;

/** The share of a wood's floor under dry leaves where the city's pack says nothing of it. */
const FALLEN = 0.3;
/** What a shader asks for with `uniform float u_fallen`. */
export const floorUniforms = (year?: YearNow) => ({ u_fallen: year?.fallen ?? FALLEN });
