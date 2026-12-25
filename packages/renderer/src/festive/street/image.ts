/**
 * An image from straight above. On its way through the streets it is under the metal dome of its
 * andas, which rolls on wheels, with flowers all round it (Inquirer 638766; Daily Tribune 2026-09-11
 * and 2026-09-14); how large that is, is not written anywhere, so that is illustrative. Set down, it
 * is a crown in the round of its halo and the mantle spread behind it, among rings of flowers.
 */
import { mix, On, type Ink, type Stage } from '../../scenes/stage';

/** `statue`: crowned, in a mantle; the others are the domes over the two images. */
export type Holy = 'statue' | 'gold' | 'silver';
/** How long and how broad the platform is with its flowers, m. */
export const PLATFORM = { long: 5, broad: 3.9 } as const;
/** How far its light reaches, m. */
export const SHINES = 13;

const GOLD: Ink = 0xffc832,
  WHITE: Ink = 0xffffff;
const LOOKS: Readonly<Record<Holy, { heart: Ink; flowers: readonly Ink[] }>> = {
  // A blue mantle among white and gold flowers.
  statue: { heart: 0x4f86ff, flowers: [WHITE, WHITE, 0xffdc5a, WHITE] },
  // The dome of the Virgin, among white flowers; and the one that goes ahead of it, among red ones.
  gold: { heart: 0xffd24a, flowers: [WHITE, WHITE, 0xffdc5a, 0x8fb4ff] },
  silver: { heart: 0xdfe8f2, flowers: [0xff4a48, WHITE, 0xff4a48, 0xffb0b0] },
};
/** Half of how long and how broad the dome is, m. */
const DOME = { long: 1.75, broad: 1.4 } as const;
/** How far the skirts of the platform stand out, m. */
const SKIRT = 0.75;
const PETALS = ['*', '%', '*', '&'];

/** What one sees of it `u` m ahead of its middle and `v` m to the right: a character and its color. */
function look(of: Holy, u: number, v: number, twinkles: number, sunny: number) {
  const { heart } = LOOKS[of];
  const [long, broad] = [PLATFORM.long / 2, PLATFORM.broad / 2];
  const [a, b] = [Math.abs(u), Math.abs(v)];
  // The dark of its skirts right round it.
  if (a > long || b > broad)
    return a < long + SKIRT && b < broad + SKIRT ? (['#', 0x4a1219] as const) : undefined;
  if (of === 'statue') {
    const off = Math.hypot(u, v);
    if (off < 0.3) return ['@', WHITE] as const;
    if (off < 0.78) return ['O', GOLD] as const;
    if (Math.hypot((u + 0.3) / 1.6, v / 1.25) < 1) return ['#', heart] as const;
  } else {
    // The dome: a knob on top, and round it metal that shines where it faces the sun.
    const off = Math.hypot(u / DOME.long, v / DOME.broad);
    if (off < 0.24) return ['@', WHITE] as const;
    if (off < 1) {
      if (off > 0.8) return ['0', mix(heart, 0, 0.28)] as const;
      if (sunny > 0.5) return ['O', mix(heart, WHITE, 0.75)] as const;
      return ['O', sunny < -0.4 ? mix(heart, 0, 0.4) : heart] as const;
    }
  }
  return petalsAt(of, u, v, twinkles);
}
/** Rings of flowers, in a gilded edge. */
export function petalsAt(of: Holy, u: number, v: number, twinkles: number): readonly [string, Ink] {
  const { flowers } = LOOKS[of];
  const [long, broad] = [PLATFORM.long / 2, PLATFORM.broad / 2];
  if (Math.abs(u) > long - 0.36 || Math.abs(v) > broad - 0.3)
    return ['#', twinkles > 0.9 ? WHITE : GOLD];
  const way = Math.floor((Math.atan2(v / broad, u / long) / Math.PI + 1) * 6);
  const ring = way + (Math.hypot(u / long, v / broad) < 0.8 ? 1 : 0);
  return [PETALS[ring & 3]!, twinkles > 0.86 ? WHITE : flowers[ring & 3]!];
}

/** Clear plastic over it in the rain, and the water that runs off that. */
const CLEAR: Ink = 0xd8ecfa,
  WATER: Ink = 0xa4d0ee;
const DROPS = ["'", ',', '.', ';'];

/** Draws one with its middle at a place, heading `angle`; `cover`: how far it is covered from the rain, 0-1. */
export function image(stage: Stage, of: Holy, x: number, y: number, angle: number, cover = 0) {
  const { wide, tall } = stage;
  const reach = PLATFORM.long / 2 + SKIRT;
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
        // The sun is in the northwest, as for the roofs.
        const sunny = -(ex + ey) / DOME.long;
        const own = (row + 9) * 32 + col + 16;
        const seen = look(of, u, v, stage.dice(own, beat), sunny);
        if (!seen) continue;
        const [glyph, ink] = cover > 0.5 ? covered(seen, u, v, stage, own) : seen;
        stage.set(col0 + col, row0 + row, glyph, ink, On.land | On.lit);
      }
  });
  // Set down it is low enough to look into. On its way it towers over all, on the ground it takes up.
  const { stand } = stage;
  if (stand && of !== 'statue') stand.andas(stand.relief, of, x, y, angle, cover);
}
/**
 * What shows of it through a sheet of clear plastic that is tied down over it: all of it, but paler,
 * with a sheen that wanders over it as it is shaken; and water that runs off all along its edge.
 */
function covered(
  [glyph, ink]: readonly [string, Ink],
  u: number,
  v: number,
  stage: Stage,
  own: number,
): readonly [string, Ink] {
  const [a, b] = [Math.abs(u) - PLATFORM.long / 2, Math.abs(v) - PLATFORM.broad / 2];
  if (a > 0 || b > 0) {
    const falls = stage.dice(own, stage.beat(2.5, stage.dice(own, 92)));
    return falls < 0.45 ? [DROPS[Math.floor(falls * 80) & 3]!, WATER] : ['#', mix(ink, 0, 0.35)];
  }
  // Its hem, all round.
  if (a > -0.36 || b > -0.3) return ['=', CLEAR];
  const sheen = Math.sin((u + v) * 1.5 + stage.time * 0.9);
  // The dome keeps its color: it is what all look at.
  const dome = Math.hypot(u / DOME.long, v / DOME.broad) < 1;
  if (sheen > 0.9 && !dome) return ['/', 0xffffff];
  return [glyph, mix(ink, CLEAR, (dome ? 0.08 : 0.24) + (dome ? 0.3 : 0.16) * Math.max(0, sheen))];
}
/** The nearest a character's own ground comes to its middle, once that is larger than a flower. */
const toward = (at: number, size: number) => Math.sign(at) * Math.max(0, Math.abs(at) - size * 0.4);

/** The light round it: gold by day, and far more of it from dusk on. */
export function shine(stage: Stage, x: number, y: number, night: number) {
  const breath = 0.04 * Math.sin(stage.time * 2.1);
  stage.glow(x, y, SHINES * (1 + 0.5 * night), 0xffc65a, 0.16 + 0.9 * night + breath);
  if (night > 0.2) stage.glow(x, y, 5, mix(0xffc65a, 0xffffff, 0.4), 0.5 * night);
}
