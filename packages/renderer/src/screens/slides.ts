/**
 * What an LED screen shows (SPEC.md §4 "LED screens"): one made-up ad after another, only as the
 * colors of its columns, which is all that is seen of it from above and all that its light needs.
 * They fade into each other, and nothing on them flashes: no column gets brighter more than twice in
 * a second (WCAG 2.3.1). Pure, so it can be unit-tested.
 */
import { sample } from '../life/random';

export const SLIDES = {
  /** How long each lasts, and how much of that it takes to fade into the next, s. */
  seconds: 9,
  fades: 1.2,
  /** How many colors a screen has from side to side. */
  columns: 8,
} as const;

export type Rgb = readonly [number, number, number];
/** What moves on it: nothing, a bright band that goes across, or a film. */
type Show = 'still' | 'sweep' | 'film';
/** The ground of an ad, what stands in the middle of it, and its band or its other light. */
type Slide = readonly [Show, ground: Rgb, middle: Rgb, light: Rgb];

export const PROGRAM: readonly Slide[] = [
  ['still', [0.95, 0.12, 0.1], [1, 0.86, 0.2], [1, 0.55, 0.12]],
  ['sweep', [0.08, 0.3, 0.95], [0.2, 0.6, 1], [0.85, 0.96, 1]],
  ['film', [0.1, 0.75, 0.35], [0.6, 0.9, 0.2], [0.1, 0.45, 0.75]],
  ['still', [0.85, 0.1, 0.62], [1, 0.75, 0.92], [0.45, 0.2, 0.95]],
  ['sweep', [1, 0.6, 0.08], [1, 0.85, 0.3], [1, 0.97, 0.8]],
  ['film', [0.12, 0.25, 0.7], [0.75, 0.25, 0.85], [0.1, 0.85, 0.9]],
  ['still', [0.05, 0.7, 0.72], [0.95, 1, 1], [0.1, 0.4, 0.9]],
  ['sweep', [0.4, 0.12, 0.85], [0.9, 0.2, 0.55], [1, 0.7, 0.95]],
];

const mix = (a: Rgb, b: Rgb, by: number): Rgb => [
  a[0] + (b[0] - a[0]) * by,
  a[1] + (b[1] - a[1]) * by,
  a[2] + (b[2] - a[2]) * by,
];
const wave = (at: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * at);

/** The colors of a slide from side to side, so many s into it. */
function shown([show, ground, middle, light]: Slide, into: number): Rgb[] {
  return Array.from({ length: SLIDES.columns }, (_, i) => {
    const side = (i + 0.5) / SLIDES.columns;
    if (show === 'film')
      // Slow clouds of its colors, as a scene of a film is.
      return mix(
        mix(ground, middle, wave(side * 0.8 + into / 4.7)),
        light,
        0.7 * wave(side * 0.6 - into / 6.1 + 0.3),
      );
    const still = mix(ground, middle, Math.abs(side - 0.5) < 0.2 ? 1 : 0);
    // Its band comes by every 3 s.
    if (show === 'sweep')
      return mix(still, light, Math.max(0, 1 - Math.abs(((into / 3) % 1) * 1.6 - 0.3 - side) * 4));
    return side < 0.2 || side > 0.8 ? mix(still, light, 0.6) : still;
  });
}

/** Which slide is on after so many s, and how far into it. */
export const slideAt = (seconds: number) => {
  const nth = Math.floor(seconds / SLIDES.seconds);
  return { nth, into: seconds - nth * SLIDES.seconds };
};
/** Each screen has an order of its own, and never the same slide twice in a row. */
const slideOf = (seed: number, nth: number): Slide => {
  const [first, step] = [sample(seed, 0, 1401), sample(seed, 1, 1401)];
  const all = PROGRAM.length;
  // Any odd step goes through all eight of them.
  return PROGRAM[(((Math.floor(first * all) + nth * (1 + 2 * Math.floor(step * 4))) % all) + all) % all]!; // prettier-ignore
};

/** The slide on which nothing moves just now, if it is one. */
export const restsOn = (seed: number, seconds: number): number | undefined => {
  const { nth, into } = slideAt(seconds);
  const still = SLIDES.seconds - into >= SLIDES.fades && slideOf(seed, nth)[0] === 'still';
  return still ? nth : undefined;
};

/** The colors of a screen's columns, from its left to its right as one looks at it, 0-1. */
export function columnsAt(seed: number, seconds: number): Rgb[] {
  const { nth, into } = slideAt(seconds);
  const now = shown(slideOf(seed, nth), into);
  const left = SLIDES.seconds - into;
  if (left >= SLIDES.fades) return now;
  const next = shown(slideOf(seed, nth + 1), into - SLIDES.seconds);
  const by = wave((1 - left / SLIDES.fades) / 2);
  return now.map((color, i) => mix(color, next[i]!, by));
}

/**
 * The time at which a screen that has come so far starts to fade into its next slide, or, for one
 * that stands `still`, is on it. One that is fading goes on doing so.
 */
export const skipped = (seconds: number, still = false) =>
  Math.max(seconds, (slideAt(seconds).nth + 1) * SLIDES.seconds - (still ? 0 : SLIDES.fades));
