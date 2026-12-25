/** What a school's contingent wears: its band, its majorettes and its flag its own two colors. */
import { mix, type Ink } from '../../scenes/stage';

/** What one of them wears: cap or helmet, coat, and what shows of legs and gloves as they swing. */
export type Uniform = readonly [cap: Ink, coat: Ink, swing: Ink];

const WHITE: Ink = 0xffffff,
  GOLD: Ink = 0xffd24a;
/** Pairs that schools like to have; none of them stands for a school there is. */
const COLORS: readonly (readonly [Ink, Ink])[] = [
  [0xd9382e, GOLD],
  [0x3a63e0, WHITE],
  [0x2f9a5c, GOLD],
  [0x8f4fd0, WHITE],
  [0xf08a2c, 0x3f6be8],
  [0x3aa0f0, GOLD],
  [0xe0508a, WHITE],
  [0x38b06a, WHITE],
  [0xb8324a, WHITE],
];
/** Cadets are plain beside them: fatigues, khaki, white, and gray. */
const CADETS: readonly Uniform[] = [
  [0xc6dc86, 0x74a045, 0x4c7034],
  [0xf4e2a8, 0xcaa25c, 0x8a6c3c],
  [WHITE, 0xdfe6f2, 0x7c88a4],
  [0xd6dee8, 0x8c9cb0, 0x5a6880],
];
const HAIR: Ink = 0xb07448;

/** The two colors of a contingent's school: never those of the one before it. */
export const colorsOf = (contingent: number) => COLORS[(contingent * 4) % COLORS.length]!;
export const cadetsOf = (contingent: number) => CADETS[(contingent * 3) % CADETS.length]!;
/** Thin plastic capes in the rain, one color to a contingent, so one can still tell them apart. */
const CAPES: readonly Ink[] = [0xc4e4f6, 0xf2d24e, 0x7fb8f4, 0xf0a0a8, 0x8fdcae];
/** What is seen of a uniform under its cape: a hood, and the shoulders of it. */
export const caped = (contingent: number, [, coat, swing]: Uniform): Uniform => {
  const cape = CAPES[(contingent * 2) % CAPES.length]!;
  return [mix(cape, WHITE, 0.55), mix(cape, coat, 0.16), swing];
};
/** Clear plastic over instruments, and over whoever plays them. */
export const CLEAR: Ink = 0xd4e8f4;
/** The youngest are sent home when a storm comes up; not those whose band is heard far off, though. */
export const isYoung = (
  contingent: number,
  bands: readonly { index: number; simulated: boolean }[],
) =>
  contingent % 5 === 3 && !bands.some(({ index, simulated }) => simulated && index === contingent);
/** Of the women's platoon more hair than cap shows from above, over a white blouse or a light one. */
export const womenOf = (contingent: number): Uniform => {
  const [cap, , swing] = cadetsOf(contingent);
  return [HAIR, cap, swing];
};
