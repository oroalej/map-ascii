/** The walls of buildings that somebody described (shared facades.ts), as the shader looks them up. */
import {
  FACADE_MATERIALS,
  FACADE_SIGN,
  FACADE_STYLES,
  type FacadeLook,
  MOST_FACADES,
} from '@atlas/shared';

/** Ints to one: which feature, its walls' and its trim's color, how it is built; and its sign. */
export const KNOWN_STRIDE = 8;

const color = (hex: string | undefined) => (hex ? parseInt(hex.slice(1), 16) + 1 : 0);
/** Six letters to an int, five bits each: A is 1, and a space 27. */
const packed = (letters: string) =>
  [...letters].reduce(
    (bits, of, i) => bits | ((of === ' ' ? 27 : of.charCodeAt(0) - 64) << (5 * i)),
    0,
  );

/** What is written on a building, as the shader reads it: twelve letters at most, and how many. */
export const packSign = (sign: string) =>
  [packed(sign.slice(0, 6)), packed(sign.slice(6)), sign.length] as const;

/** Those with a feature on the map, by its index in the cells' record; the rest are zeros. */
export function knownFacades(
  looks: readonly FacadeLook[],
  indexOf: (building: string) => number,
): Int32Array {
  const known = new Int32Array(MOST_FACADES * KNOWN_STRIDE);
  let at = 0;
  for (const look of looks) {
    const index = indexOf(look.building);
    if (index <= 0) continue;
    const sign = look.sign?.slice(0, FACADE_SIGN) ?? '';
    known.set(
      [
        index,
        color(look.color),
        color(look.trim),
        // From 1 each, 0 being whatever its class and height say.
        (look.style ? FACADE_STYLES.indexOf(look.style) + 1 : 0) |
          ((look.material ? FACADE_MATERIALS.indexOf(look.material) + 1 : 0) << 5) |
          ((look.storeys ?? 0) << 8),
        ...packSign(sign),
        0,
      ],
      at,
    );
    at += KNOWN_STRIDE;
    if (at === known.length) break;
  }
  return known;
}
