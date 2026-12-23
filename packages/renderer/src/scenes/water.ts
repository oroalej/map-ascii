/** What a scene's river does with the light and the boats on it. */
import type { ScenePath } from '@atlas/shared';
import { clamp, dimmed, mix, On, type Ink, type Plan, type Stage } from './stage';

/** How far a character is from a line on the ground, m. */
export function awayFrom(stage: Stage, line: ScenePath) {
  const { wide, tall } = stage;
  const points = line.map((at) => stage.spot(at));
  return (col: number, row: number) => {
    const x = col * wide;
    const y = row * tall;
    let least = Infinity;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1]!;
      const dx = points[i]![0] - from[0];
      const dy = points[i]![1] - from[1];
      const offX = x - from[0];
      const offY = y - from[1];
      const share = clamp((offX * dx + offY * dy) / (dx * dx + dy * dy || 1));
      least = Math.min(least, (offX - dx * share) ** 2 + (offY - dy * share) ** 2);
    }
    return Math.sqrt(least);
  };
}

/** Water by night, which whatever shines in it fades to. */
const DEPTH: Ink = 0x0c1a2c;
/** How often a ripple breaks up a reflection anew, a second. */
const RIPPLES = 4;

/** The light of a flame in the water under it: a trembling streak, `long` rows down. */
export function streak(
  stage: Stage,
  col: number,
  row: number,
  long: number,
  ink: Ink,
  own: number,
) {
  for (let k = 0; k < long; k++) {
    const share = k / long;
    if (stage.dice(own * 16 + k, stage.beat(RIPPLES, stage.dice(own + k, 81)) & 1023) < 0.08 + 0.42 * share) continue; // prettier-ignore
    const sways = Math.round(Math.sin(stage.time * 1.9 + own + k * 1.1) * share * 1.6);
    const glyph = share < 0.25 ? '!' : share < 0.55 ? '|' : share < 0.8 ? ':' : '.';
    stage.set(col + sways, row + k, glyph, mix(ink, DEPTH, 0.75 * share), On.water | On.lit); // prettier-ignore
  }
}

/** Characters that lean the other way, or stand on their head, in the water. */
const UPSIDE: Readonly<Record<string, string>> = {
  '/': '\\',
  '\\': '/',
  '^': 'v',
  v: '^',
  M: 'W',
  W: 'M',
  _: '-',
  "'": '.',
  '"': ':',
  i: '!',
};
/**
 * A drawing upside down in the water that begins at `top`, `long` rows of it: the ripples push its
 * rows to and fro, and tear them the more the further down they are.
 */
export function mirrored(
  stage: Stage,
  { glyphs, parts, inks }: Plan,
  left: number,
  top: number,
  long: number,
  shine: number,
) {
  for (let k = 0; k < long; k++) {
    // It is seen a little shorter than what stands over it.
    const from = glyphs.length - 1 - Math.floor(k * 1.25);
    if (from < 0) return;
    const share = k / long;
    const sways = Math.round(Math.sin(stage.time * 2.1 + k * 0.85) * (0.5 + share * 1.9));
    const [line, part] = [glyphs[from]!, parts[from]!];
    for (let col = 0; col < line.length; col++) {
      const ink = inks[part[col]!];
      if (ink === undefined) continue;
      const torn = stage.dice(k * 128 + (col >> 1), stage.beat(RIPPLES, stage.dice(k, 82)) & 1023);
      if (torn < 0.04 + 0.3 * share) continue;
      const glyph = torn < 0.2 + 0.4 * share ? (torn < 0.24 ? '-' : '~') : (UPSIDE[line[col]!] ?? line[col]!); // prettier-ignore
      stage.set(left + col + sways, top + k, glyph, dimmed(mix(ink, DEPTH, 0.22 + 0.42 * share), 1 - shine), On.water | On.lit); // prettier-ignore
    }
  }
}
