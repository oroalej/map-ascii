/**
 * An image on its platform from straight above, as large as it is: a crown in the round of its halo
 * and the mantle spread behind it, or a cloth with a face in a gold frame, among rings of flowers.
 */
import { mix, On, type Ink, type Stage } from '../../scenes/stage';

/** `statue`: crowned, in a mantle; `cloth`: a painted cloth in a frame. */
export type Holy = 'statue' | 'cloth';
/** How long and how broad the platform is with its flowers, and how far its poles stick out, m. */
export const PLATFORM = { long: 5, broad: 3.6, poles: 1.3 } as const;
/** How far its light reaches, m. */
export const SHINES = 13;

const GOLD: Ink = 0xffc832,
  WHITE: Ink = 0xffffff,
  WOOD: Ink = 0xd89a4a;
const LOOKS: Readonly<Record<Holy, { heart: Ink; flowers: readonly Ink[] }>> = {
  // A blue mantle among white and gold flowers.
  statue: { heart: 0x4f86ff, flowers: [WHITE, WHITE, 0xffdc5a, WHITE] },
  // Dark red velvet round it, and red and white flowers.
  cloth: { heart: 0xd8a068, flowers: [0xff4a48, WHITE, 0xff4a48, 0xffb0b0] },
};
/** How far the skirts of the platform stand out, m. */
const SKIRT = 0.75;
const PETALS = ['*', '%', '*', '&'];

/** What one sees of it `u` m ahead of its middle and `v` m to the right: a character and its color. */
function look(of: Holy, u: number, v: number, twinkles: number, poles: boolean) {
  const { heart, flowers } = LOOKS[of];
  const [long, broad] = [PLATFORM.long / 2, PLATFORM.broad / 2];
  const [a, b] = [Math.abs(u), Math.abs(v)];
  if (a > long || b > broad) {
    // The poles, two on either side of the middle, and the dark of its skirts right round it.
    if (poles && a > long && a <= long + PLATFORM.poles && Math.abs(b - broad * 0.6) < 0.42)
      return ['=', WOOD] as const;
    return a < long + SKIRT && b < broad + SKIRT ? (['#', 0x4a1219] as const) : undefined;
  }
  // Its head in the round of its crown; or the frame round the cloth, and the face on it.
  if (of === 'statue') {
    const off = Math.hypot(u, v);
    if (off < 0.3) return ['@', WHITE] as const;
    if (off < 0.78) return ['O', GOLD] as const;
    if (Math.hypot((u + 0.3) / 1.6, v / 1.25) < 1) return ['#', heart] as const;
  } else if (a < 1.3 && b < 1.1) {
    if (a > 0.8 || b > 0.7) return ['#', GOLD] as const;
    return a < 0.4 && b < 0.4 ? (['@', 0xffe6c0] as const) : (['%', heart] as const);
  }
  // Rings of flowers, in a gilded edge.
  if (a > long - 0.36 || b > broad - 0.3) return ['#', twinkles > 0.9 ? WHITE : GOLD] as const;
  const way = Math.floor((Math.atan2(v / broad, u / long) / Math.PI + 1) * 6);
  const ring = way + (Math.hypot(u / long, v / broad) < 0.8 ? 1 : 0);
  return [PETALS[ring & 3]!, twinkles > 0.86 ? WHITE : flowers[ring & 3]!] as const;
}

/** Draws one with its middle at a place, heading `angle`; without `poles`, where it has been set down. */
export function image(stage: Stage, of: Holy, x: number, y: number, angle: number, poles = true) {
  const { wide, tall } = stage;
  const reach = PLATFORM.long / 2 + PLATFORM.poles;
  if (!stage.sees(x, y, reach)) return;
  // Its middle in the middle of a character, so its head never falls between two.
  const [col0, row0] = [Math.floor(x / wide), Math.floor(y / tall)];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [across, down] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
  const beat = stage.beat(3);
  const small = wide > 1.2;
  stage.whole(x, y, () => {
    for (let row = -down; row <= down; row++)
      for (let col = -across; col <= across; col++) {
        const [dx, dy] = [col * wide, row * tall];
        // From farther up, a character it covers a part of is its own.
        const [ex, ey] = small ? [toward(dx, wide), toward(dy, tall)] : [dx, dy];
        const [u, v] = [ex * cos + ey * sin, ey * cos - ex * sin];
        const seen = look(of, u, v, stage.dice((row + 9) * 32 + col + 16, beat), poles);
        if (!seen) continue;
        const [glyph, ink] = seen;
        const drawn = glyph === '=' ? lean(cos, sin) : glyph;
        stage.set(col0 + col, row0 + row, drawn, ink, On.land | On.lit);
      }
  });
}
/** The nearest a character's own ground comes to its middle, once that is larger than a flower. */
const toward = (at: number, size: number) => Math.sign(at) * Math.max(0, Math.abs(at) - size * 0.4);
/** A pole, the way it runs. */
const lean = (cos: number, sin: number) =>
  Math.abs(sin) < 0.38 ? '=' : Math.abs(cos) < 0.38 ? '|' : cos * sin > 0 ? '\\' : '/';

/** The light round it: gold by day, and far more of it from dusk on. */
export function shine(stage: Stage, x: number, y: number, night: number) {
  const breath = 0.04 * Math.sin(stage.time * 2.1);
  stage.glow(x, y, SHINES * (1 + 0.5 * night), 0xffc65a, 0.16 + 0.9 * night + breath);
  if (night > 0.2) stage.glow(x, y, 5, mix(0xffc65a, 0xffffff, 0.4), 0.5 * night);
}
