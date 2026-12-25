/** Who walks together in a crowd, by what they are out for. */
import { sample } from '../random';
import { Paint } from '../vehicles';
import type { Company } from './afoot';

const SHIRTS = [
  ...[Paint.white, Paint.sky, Paint.blue, Paint.yellow, Paint.green, Paint.graphite, Paint.red],
] as const;
/** What families put on for church is lighter. */
const SUNDAY = [
  ...[Paint.white, Paint.white, Paint.sky, Paint.pink, Paint.yellow, Paint.cream, Paint.blue],
] as const;
const oneOf = <T>(of: readonly T[], share: number): T => of[Math.floor(share * of.length)]!;
/** The place of the `i`th of several who go two by two. */
const twos = (i: number) => ({ lateral: i % 2, back: i >> 1 });

export const alone = (seed: number): Company => [
  { figure: 'adult', paint: oneOf(SHIRTS, sample(seed, 0, 1)), lateral: 0, back: 0 },
];

/** One in a white shirt, or two or three friends. */
export function pupils(seed: number): Company {
  const many = 1 + Math.floor(sample(seed, 0, 2) ** 2 * 3);
  return Array.from({ length: many }, (_, i) => ({
    figure: sample(seed, i, 3) < 0.8 ? 'child' : 'adult',
    paint: sample(seed, i, 4) < 0.85 ? Paint.white : Paint.sky,
    ...twos(i),
  }));
}

/** Two who are grown up, and up to three children, the smaller ones first. */
export function family(seed: number): Company {
  const children = Math.floor(sample(seed, 0, 5) * 3.6);
  return Array.from({ length: 2 + children }, (_, i) => ({
    figure: i < 2 ? 'adult' : 'child',
    paint: oneOf(SUNDAY, sample(seed, i, 6)),
    ...twos(i),
  }));
}
