/**
 * Where grass dries first (life/year.ts `dry`): in patches that keep to the ground, so they hold still
 * while the map is dragged and zoomed. They come in three sizes at once: from afar the large ones are
 * a few characters wide, and up close the small ones are.
 */
import { bandVisibility, CLASS_ZOOM, utilitySeed, ZOOM_FADE } from '@atlas/shared';
import { classId, type RenderClass } from '../classes';
import { skyNoise, type Meters } from './sky';
import { DRIES, driesHow, turned, TURN } from './year';

/**
 * Patches of about 70 m, 16 m and 4 m: lattice cells to the meter wrap (sky.ts), how the lattice is
 * turned, so that no edge runs with the characters' rows, and what each weighs. Whole numbers keep
 * the turned ones whole across the wrap.
 */
const SIZES = [
  { cells: 83, turn: [1, 1], weight: 0.2 },
  { cells: 229, turn: [2, 1], weight: 0.45 },
  { cells: 1018, turn: [1, -2], weight: 0.35 },
] as const;
/** What nearly all of the three together lies between: spread out, they come as even as dice. */
const EVEN = [0.25, 0.75] as const;
const seedOf = (i: number) => utilitySeed('grass:dry', i);

/** How late the grass at a place dries, 0-1: about a third of the ground lies below a third. */
export function driesAt([x, y]: Meters): number {
  const all = SIZES.reduce(
    (sum, { cells, turn: [a, b], weight }, i) =>
      sum + weight * skyNoise([a * x + b * y, a * y - b * x], cells, seedOf(i)),
    0,
  );
  const at = Math.min(1, Math.max(0, (all - EVEN[0]) / (EVEN[1] - EVEN[0])));
  return at * at * (3 - 2 * at);
}

/** What is dry about a place: the share of all grass that is, and where on the ground it lies, m. */
export type Dryness = { share: number; at: Meters };
/** How far the grass so many meters east and south of there has dried, 0-1, by its class. */
export const strawAround = (
  { share, at }: Dryness,
  east: number,
  south: number,
  cls: RenderClass | undefined,
): number =>
  share > 0
    ? turned(Math.min(1, share * driesHow(cls)), driesAt([at[0] + east, at[1] + south]))
    : 0;

/** The weeds come in where the houses are all there: before, a whole town would be open ground. */
const WEEDS_ZOOM = { min: CLASS_ZOOM.building.min + ZOOM_FADE };
/**
 * How late the weeds on open ground may dry (`driesAt`) and be straw by now, 0-1, as the pick pass
 * draws them (shaders/ascii.ts): on about half of the ground at most, and none while no grass is dry.
 */
export const weedsDry = (share: number, zoom: number): number =>
  Math.min(0.7, (1 + TURN) * DRIES.weeds * share) * bandVisibility(WEEDS_ZOOM, zoom);

/**
 * The same for shaders, after `skyNoiseGlsl` (sky.ts) and `strawGlsl` (year.ts); nothing is worked
 * out while no grass is dry.
 */
export const patchGlsl = /* glsl */ `
float driesAt(vec2 m) {
  return smoothstep(${EVEN.join(', ')}, ${SIZES.map(
    ({ cells, turn: [a, b], weight }, i) =>
      `${weight} * skyNoise(${a}.0 * m + ${b}.0 * vec2(m.y, -m.x), ${cells}, ${seedOf(i)}u)`,
  ).join(' + ')});
}
float driesHow(int cls) { return ${(['grass', 'park', 'pitch'] as const)
  .map((name) => `cls == ${classId(name)} ? ${DRIES[name].toFixed(2)} : `)
  .join('')}${DRIES.bed.toFixed(2)}; }
float strawOf(float late, float dries) { return u_straw > 0.0 ? turned(min(u_straw * dries, 1.0), late) : 0.0; }
float strawOn(vec2 meters, float dries) { return u_straw > 0.0 ? strawOf(driesAt(meters), dries) : 0.0; }
`;
