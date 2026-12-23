/**
 * Where whoever has to go is out of sight without a pop (wildlife/pigeons.ts): in under the nearest
 * roof or tree, or past the edge of the screen. By the ground as it was last read.
 */
import { localMetricProjection } from '@atlas/shared';
import { classId, renderClasses, roofClasses } from '../classes';
import type { ClassRead } from '../in-view';
import type { LngLat } from './scene';

const OUT = {
  /** How many ways are looked at, and how far, m. */
  ways: 24,
  far: 100,
  /** So far in, m and characters more, nothing of them shows. */
  under: 1.6,
  characters: 1.5,
  /** So far beyond the edge of the screen, m, they are gone. */
  beyond: 4,
  /** What a meter on a street counts for more than one on open ground. */
  street: 3,
} as const;

/** Whoever walks there is under it. */
const COVER: ReadonlySet<number> = new Set([
  ...(['tree_crown', 'trees', ...roofClasses] as const).map(classId),
]);
const STREETS: ReadonlySet<number> = new Set(
  (['road_major', 'road_mid', 'road_minor', 'rail'] as const).map(classId),
);
const WATER: ReadonlySet<number> = new Set(
  renderClasses.filter((name) => name.startsWith('water')).map(classId),
);

/**
 * The end of the shortest way out from a place, m east and north of it, where a character covers
 * `wide` meters; none if there is water all round.
 */
export function wayOut(
  at: LngLat,
  read: ClassRead | undefined,
  wide: number,
): { x: number; y: number } | undefined {
  if (!read) return undefined;
  const { texels, left, top, width, height } = read;
  const [col, row] = read.toCell(...at);
  const [right, down] = read.toCell(...localMetricProjection([...at]).from([100, -100]));
  /** What is there: undefined off the screen. */
  const classAt = (x: number, y: number) => {
    const c = Math.floor(col + (x * (right - col)) / 100) - left,
      r = Math.floor(row - (y * (down - row)) / 100) - top;
    return c < 0 || r < 0 || c >= width || r >= height ? undefined : texels[4 * (r * width + c)]!;
  };
  const deep = OUT.under + OUT.characters * wide;
  let best: { x: number; y: number } | undefined;
  let least = Infinity;
  for (let i = 0; i < OUT.ways; i++) {
    const way = (2 * Math.PI * i) / OUT.ways;
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    let [sum, under] = [0, 0];
    for (let far = 0.5; far < OUT.far && sum < least; far += 0.5) {
      const cls = classAt(cos * far, sin * far);
      if (cls === undefined) {
        [best, least] = [{ x: cos * (far + OUT.beyond), y: sin * (far + OUT.beyond) }, sum];
        break;
      }
      if (WATER.has(cls)) break;
      under = COVER.has(cls) ? under + 0.5 : 0;
      if (under >= deep) {
        [best, least] = [{ x: cos * far, y: sin * far }, sum];
        break;
      }
      sum += 0.5 * (STREETS.has(cls) ? OUT.street : 1);
    }
  }
  return best;
}
