/**
 * The rivers that carry a mountain's mud through a city (`<city>.silt.json`, DATA.md): their middle
 * lines on their way down from it, and where one of them runs into another. What is drawn of it, and
 * when, is the renderer's. Zod-free: the browser checks it with `isSilt`.
 */

/** Water on its way: how far it has come from the mountain's foot, m, and how much of it is from there. */
export type SiltWater = {
  /** Below 0 it still has so far to go to that foot: up there the rain washes the mud in all along. */
  from: number;
  /** 0–1: less than all of it once it has mixed with a river that comes from elsewhere. */
  part: number;
};

/** A stretch of river between two places where waterways meet. */
export type SiltReach = {
  /** Its middle, downstream: steps of `SILT_STEP` degrees east and north, the first from 0, 0. */
  line: number[];
  /** Half its width at each of those points, dm. */
  half: number[];
  /**
   * The river's own water at its start; none if that has nothing from the mountain. With no `joins`
   * either it is the end of a clear river that muddy water runs into, for that to keep off.
   */
  own?: SiltWater;
  /**
   * The water that ran into it `since` m before its start, from its left (-1) or its right bank (1)
   * looking downstream, and how much of its width that takes, 0–1.
   */
  joins?: SiltWater & { bank: -1 | 1; share: number; since: number };
  /** No other follows it: here the map ends, or the water. */
  ends?: true;
};

export type Silt = { reaches: SiltReach[] };

/** Degrees to a step of a line: about 1.1 m. */
export const SILT_STEP = 1e-5;

const part = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && value <= 1;
const isWater = (value: unknown): value is SiltWater => {
  if (!value || typeof value !== 'object') return false;
  const water = value as Partial<SiltWater>;
  return Number.isInteger(water.from) && part(water.part);
};

function isReach(value: unknown): value is SiltReach {
  if (!value || typeof value !== 'object') return false;
  const { line, half, own, joins, ends } = value as Partial<SiltReach>;
  return (
    Array.isArray(line) &&
    Array.isArray(half) &&
    half.length >= 2 &&
    line.length === 2 * half.length &&
    line.every((step) => Number.isInteger(step)) &&
    half.every((width) => Number.isInteger(width) && width > 0) &&
    (ends === undefined || ends === true) &&
    (own === undefined || isWater(own)) &&
    (joins === undefined ||
      (isWater(joins) &&
        (joins.bank === 1 || joins.bank === -1) &&
        part(joins.share) &&
        Number.isInteger(joins.since) &&
        joins.since >= 0))
  );
}

export const isSilt = (value: unknown): value is Silt =>
  !!value &&
  typeof value === 'object' &&
  Array.isArray((value as Partial<Silt>).reaches) &&
  (value as Silt).reaches.every(isReach);

/** How muddy a river looks once such a share of it is mud: a little of that colors a lot of water. */
export const mixedPart = (share: number) => Math.sqrt(share);

/** A reach's points, lng, lat. */
export function siltLine({ line }: Pick<SiltReach, 'line'>): [number, number][] {
  let [x, y] = [0, 0];
  return Array.from({ length: line.length / 2 }, (_, i) => {
    x += line[2 * i]!;
    y += line[2 * i + 1]!;
    return [x * SILT_STEP, y * SILT_STEP];
  });
}

/** The steps that lead along such points. */
export function siltSteps(points: readonly (readonly [number, number])[]): number[] {
  let [x, y] = [0, 0];
  return points.flatMap(([lng, lat]) => {
    const [col, row] = [Math.round(lng / SILT_STEP), Math.round(lat / SILT_STEP)];
    const step = [col - x, row - y];
    [x, y] = [col, row];
    return step;
  });
}
