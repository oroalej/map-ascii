/** Sheets of canvas from above: tied at their corners over a grave or a stand, and moved by the wind. */
import { mix, type Ink, type Stage } from '../../scenes/stage';

/** Blue and orange ones above all, some green and white. */
export const CLOTHS: readonly Ink[] = [0x3f82ee, 0x3f82ee, 0xf0903a, 0x3fae78, 0xe8e6dc];

export type Sheet = {
  own: number;
  /** Its colors by the light of the place, and how much of a lamp under it shines through, 0-1. */
  ink: Ink;
  lit: number;
  gale: number;
  on: number;
};

/** One, `size` m along `angle` and across it: a ridge down its middle, and folds that run with the wind. */
export function canvas(
  stage: Stage,
  x: number,
  y: number,
  size: readonly [number, number],
  angle: number,
  { own, ink, lit, gale, on }: Sheet,
) {
  const { wide, tall, time } = stage;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // A character at least, or it would be there and gone as the map pans.
  const length = Math.max(size[0], (Math.abs(cos) * wide + Math.abs(sin) * tall) * 1.02),
    width = Math.max(size[1], (Math.abs(sin) * wide + Math.abs(cos) * tall) * 1.02);
  const reach = Math.hypot(length, width) / 2;
  if (!stage.sees(x, y, reach + 1)) return;
  const own_ = (own & 63) * 0.7;
  const pace = time * (1.1 + 4 * gale);
  const glows = mix(ink, 0xffd080, 0.5);
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const u = (dx * cos + dy * sin) / length,
        v = (dy * cos - dx * sin) / width;
      if (Math.abs(u) >= 0.5 || Math.abs(v) >= 0.5) continue;
      const fold = Math.sin(u * length * 1.7 + v * 3 - pace + own_);
      const ridge = Math.abs(v * width) < tall / 2;
      // Whatever burns under it shines through where it is thickest.
      const through = lit * (1 - 2.6 * (u * u + v * v));
      const shade = ridge ? 0.4 : (v < 0 ? 0.12 : -0.2) + 0.2 * (0.4 + 0.6 * gale) * fold;
      const cloth = mix(ink, shade > 0 ? 0xffffff : 0, Math.abs(shade));
      const glyph = ridge ? '=' : fold > 0.75 - 0.5 * gale ? '%' : '#';
      stage.set(col, row, glyph, through > 0 ? mix(cloth, glows, through) : cloth, on);
    }
  // The pegs at its corners.
  if (wide > 0.8) return;
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const [u, v] = [a * (length / 2 + 0.8 * wide), b * (width / 2 + 0.35 * tall)];
      stage.mark(x + u * cos - v * sin, y + u * sin + v * cos, b < 0 ? '.' : "'", mix(ink, 0x8a8a80, 0.6), on); // prettier-ignore
    }
}
