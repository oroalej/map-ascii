/** Small dome tents from above, two poles crossed over each, and the light of a lamp inside through the cloth. */
import { mix, On, type Ink, type Stage } from '../../scenes/stage';

/** How long and broad one is, m, and how high up its poles cross. */
export const TENT = { long: 3, high: 1.2 } as const;

/** One of each size, the largest first: `.` what one sees of the cloth, as it is lit or not. */
const TENTS = [
  [
    '   .-^^^-.   ',
    '  /\\...../\\  ',
    ' /..\\.../..\\ ',
    '(....>X<....)',
    ' \\../...\\../ ',
    '  \\/.....\\/  ',
    "   '-___-'   ",
  ],
  ['  .-^-.  ', ' /\\.../\\ ', '(..>X<..)', ' \\/...\\/ ', "  '-_-'  "],
  ['/^^^\\', '(>X<)', '\\___/'],
  ['/^\\', '\\_/'],
] as const;
/** What the poles are drawn with within the outline. */
const POLES: ReadonlySet<string> = new Set(['>', '<', 'X']);

/** How large one is drawn, in characters: as large as it is, but never so small that nobody could tell what it is. */
export const sizeOf = ({ wide }: Pick<Stage, 'wide'>) => {
  if (wide > 5) return undefined;
  const cols = TENT.long / wide;
  return TENTS[cols > 11 ? 0 : cols > 5 ? 1 : wide < 2 ? 2 : 3];
};

/**
 * One with its middle at a place, m, `lit` 0-1 by night. `own` tells it from the others; `aloft` if
 * it stands in a clearing of a wood, where nothing is over it.
 */
export function tent(
  stage: Stage,
  x: number,
  y: number,
  ink: Ink,
  { lit, night, own, on }: { lit: number; night: number; own: number; on: number },
) {
  const { wide, tall, time } = stage;
  const glow = lit * night;
  const drawing = sizeOf(stage);
  const [left, top] = [Math.floor(x / wide), Math.floor(y / tall)];
  // A lamp that hangs in it swings a little.
  const sway = 0.06 * Math.sin(time * 1.7 + own * 5) + 0.04 * Math.sin(time * 0.6 + own * 11);
  const shines = glow * (0.94 + sway);
  const rule = on | (glow > 0.05 ? On.lit : 0);
  if (glow > 0.05) stage.glow(x, y, 13, mix(ink, 0xffffff, 0.08), 0.85 * shines);
  if (!drawing) {
    if (glow > 0.05 || night < 0.5) stage.set(left, top, '^', mix(ink, 0xffffff, 0.3 * glow), rule);
    return;
  }
  const [cols, rows] = [drawing[0].length, drawing.length];
  // Whoever is inside is between the lamp and the cloth.
  const large = cols > 5;
  const inside = Math.round((cols / 5) * Math.sin(time * 0.23 + own * 7) + 0.4 * Math.sin(time * 0.9 + own)); // prettier-ignore
  const put = (dc: number, dr: number, high: number, glyph: string, color: Ink) => {
    if (!stage.stand) return stage.set(left + dc, top + dr, glyph, color, rule);
    stage.stand.relief.stand(left + dc, top + dr).dot(high, glyph, color, rule);
  };
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const drawn = drawing[row]![col]!;
      if (drawn === ' ') continue;
      const [dc, dr] = [col - ((cols - 1) >> 1), row - (rows >> 1)];
      const out = Math.hypot((2 * dc) / cols, (2 * dr) / rows);
      const high = TENT.high * Math.max(0, 1 - out * out);
      const pole = POLES.has(drawn);
      const cloth = drawn === '.' && row > 0 && row < rows - 1;
      const shadow = glow > 0.3 && large && Math.abs(dc - inside) < (cols > 9 ? 2 : 1) && dr >= 0 && row < rows - 1; // prettier-ignore
      const glyph = cloth ? (glow > 0.05 ? ':' : night > 0.5 ? '.' : ':') : drawn;
      // Brightest round the lamp.
      const near = shines * Math.max(0, 1 - 0.75 * out);
      const base = mix(ink, 0, 0.62 * night + (cloth ? 0.12 : 0));
      const warm = mix(ink, 0xffffff, pole ? 0.62 : 0.42 * near + 0.1);
      const color = glow > 0.05 ? mix(base, warm, Math.min(1, 0.55 * glow + near)) : pole ? mix(base, 0xffffff, 0.22) : base; // prettier-ignore
      put(dc, dr, high, glyph, shadow ? mix(color, 0, 0.62) : color);
    }
}

/** Light on the ground that it throws out, ring by ring, as dots where nothing else is drawn. */
export function pool(
  stage: Stage,
  x: number,
  y: number,
  reach: number,
  ink: Ink,
  strength: number,
  on: number,
) {
  const { wide, tall } = stage;
  const [left, right] = [Math.floor((x - reach) / wide), Math.ceil((x + reach) / wide)];
  const [top, bottom] = [Math.floor((y - reach) / tall), Math.ceil((y + reach) / tall)];
  const [c0, r0] = stage.corner;
  for (let row = Math.max(0, top); row < Math.min(stage.rows, bottom); row++)
    for (let col = Math.max(0, left); col < Math.min(stage.cols, right); col++) {
      const share = 1 - Math.hypot((col + 0.5) * wide - x, (row + 0.5) * tall - y) / reach;
      // Every other character of the ground, so that it shows between them.
      if (share <= 0 || (share < 0.6 && (c0 + col + r0 + row) & 1) || !stage.isFree(col, row))
        continue;
      stage.set(col, row, share > 0.5 ? ':' : '.', mix(0, ink, strength * Math.min(1, 0.3 + 1.1 * share)), on | On.lit | On.floor); // prettier-ignore
    }
}
