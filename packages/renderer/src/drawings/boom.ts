/**
 * The boom of a line truck and who works in its basket (life/line-repair.ts), in characters, seen from
 * straight above: a thick arm over the street, from its turntable to the line.
 */
import { sample } from '../life/exhaust';
import { stringMarks, type Mark } from './kites';
import type { Art } from './stamps';

/** The arm, its joints, the basket, a hard hat, the vest under it, the cones beside the truck, and the light on its roof. */
export const BOOM_COLORS = {
  arm: 0xffa52e,
  joint: 0xffd27a,
  basket: 0xf4ecd8,
  hat: 0xffe23e,
  vest: 0xff7a1e,
  cone: 0xff7a1e,
  lamp: 0xffd27a,
} as const;
/** Dry earth, in the bed of a dump truck and in the bucket of an excavator. */
export const EARTH = 0xc99f6a;
/** The arm of an excavator: how far before its middle it has its foot and how high its elbow is, m; how wide its bucket is; its colors. */
export const DIGGER = {
  foot: 1.2,
  high: 4.8,
  bucket: 1.3,
  arm: 0xffc02e,
  joint: 0xfff0b8,
  steel: 0xb9c0c6,
} as const;
/** Where the cones stand, m ahead of the truck's middle and to its right: by who stays below, and behind it. */
export const CONES = [
  [4.9, 1],
  [-4.5, 1.2],
] as const;

/** The basket from above at each size of the characters: its rim, and a head with shoulders in it. */
export const BASKETS: readonly Art[] = [
  [
    ['.---.', 'ppppp'],
    ['|(@)|', 'pcacp'],
    ["'---'", 'ppppp'],
  ],
  [['[@]', 'pap']],
  [['[@]', 'pap']],
  [['[o]', 'pap']],
  [['o', 'a']],
];

/** Up to which size of the characters the arm is two of them thick. */
const THICK = 1;
/**
 * The arm, from its turntable to so many characters across and down from there, a joint half way. It
 * ends where the basket begins.
 */
export function armMarks([across, down]: readonly [number, number], size: number) {
  const marks = stringMarks([
    [0.5, 0.5],
    [across + 0.5, down + 0.5],
  ]);
  const middle = Math.floor(marks.length / 2);
  return marks.flatMap((mark, i): (Mark & { joint: boolean })[] => {
    const joint = !i || (i === middle && marks.length > 4);
    const level = "-'.".includes(mark.glyph);
    const glyph = joint ? 'O' : level ? '=' : mark.glyph;
    const one = { ...mark, glyph, joint };
    return size > THICK || level || joint ? [one] : [one, { ...one, col: one.col + 1 }];
  });
}

/** Little sparks at the line while they work on it: how many times a second it may, how often it does, for how long of that, and how far they fly, in characters. */
const ARC = { rate: 1.6, share: 0.6, burns: 0.7, reach: 4, sparks: 7 } as const;
const HOT = [0xffffff, 0xfff0a0, 0xffb040] as const;
/** They come off one side of the `basket` or the other, and leave who is in it to be seen. */
export function arcMarks(time: number, seed: number, basket: Art): (Mark & { color: number })[] {
  const beat = Math.floor(time * ARC.rate);
  const age = (time * ARC.rate - beat) / ARC.burns;
  if (age >= 1 || sample(seed, beat, 1) >= ARC.share) return [];
  const step = Math.floor(age * HOT.length);
  const color = HOT[step]!;
  const [wide, tall] = [basket[0]![0].length / 2, basket.length / 2];
  const sparks = Array.from({ length: ARC.sparks }, (_, i) => {
    const way = ((i + sample(seed, beat, 8 + i)) / ARC.sparks) * 2 * Math.PI;
    const off = wide + ARC.reach * (0.3 + 0.7 * sample(seed, beat, 16 + i)) * Math.sqrt(age);
    return { glyph: "+'."[step]!, col: Math.cos(way) * off, row: Math.sin(way) * off * 0.6, color };
  }).filter(({ col, row }) => Math.abs(col) > wide || Math.abs(row) > tall);
  const side = sample(seed, beat, 2) < 0.5 ? -1 : 1;
  return step ? sparks : [{ glyph: '*', col: side * (wide + 0.5), row: 0, color }, ...sparks];
}
