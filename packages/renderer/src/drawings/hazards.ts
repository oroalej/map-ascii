/**
 * The light that hazard lamps throw on the water a vehicle stands in (SPEC.md §4 "Storms"), seen from
 * straight above: a few amber glints round each of its four corners for as long as they are on.
 */
import { WADING, type Ripple } from './wading';

export const HAZARD_LIGHT = {
  /** Their color, from the lamp outward, by night and by day, when the sky outshines them. */
  night: [0xffa62e, 0xff9620, 0xd87818, 0xa85c14, 0x7e460e],
  day: [0xf09a30, 0xc88038, 0x9a6a38],
  /** Where each of them is from its lamp, characters out from its side and out from its end. */
  glints: [
    [1, 0],
    [0.3, 1],
    [1.6, 1],
    [2.4, 0.2],
    [0.9, 2],
  ],
  /** How far from its middle to its end a lamp is. */
  lamp: 0.88,
} as const;

/** Columns to the right and rows down, for a meter. */
type Way = readonly [number, number];

/** The glints round a vehicle, in characters from its middle: `ahead` and `right` are a meter that way. */
export function hazardGlints(
  { length, width }: { length: number; width: number },
  ahead: Way,
  right: Way,
  { size, night, time }: { size: number; night: boolean; time: number },
): Ripple[] {
  if (size > WADING.whole) return [];
  const colors = night ? HAZARD_LIGHT.night : HAZARD_LIGHT.day;
  // A character along it, and across it, m.
  const [step, aside] = [ahead, right].map(
    (way) => 1 / Math.max(Math.abs(way[0]), Math.abs(way[1])),
  ) as [number, number];
  // The water under them never lies still.
  const flow = Math.floor(time * WADING.crests);
  return [-1, 1].flatMap((end) =>
    [-1, 1].flatMap((side) =>
      colors.map((color, i) => {
        const [out, on] = HAZARD_LIGHT.glints[i]!;
        const along = end * ((HAZARD_LIGHT.lamp * length) / 2 + on * step),
          across = side * (width / 2 + (1 + out) * aside);
        return {
          glyph: (flow + i + (end + side) / 2) & 1 ? '~' : '-',
          across: ahead[0] * along + right[0] * across,
          down: ahead[1] * along + right[1] * across,
          color,
        };
      }),
    ),
  );
}
