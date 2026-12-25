/**
 * The light a streetlight sends out as it comes on (wave.ts), so that nobody has to look for it: a
 * ring of characters that opens over the street, one step after another, and is gone. No place has
 * more than one of them.
 */
import type { Touch } from '../touch/touches';

/**
 * How long a step of the ring lasts, s, and its steps: how far out each is, m, and its color. It ends
 * well within the light on the ground, so that two lamps never meet.
 */
const STEP_S = 0.17;
const RINGS = [
  { out: 1.2, color: 0xf2f8ff },
  { out: 2.4, color: 0xfff0c4 },
  { out: 3.6, color: 0xffdc8c },
  { out: 4.8, color: 0xf0b458 },
  { out: 6, color: 0xc08a3c },
] as const;
/** The strokes of a ring, from east by south, an eighth of a turn each. */
const STROKES = '|/-\\';
/** How many glints there are at once; the oldest makes room. */
const MOST = 6;

const nearest = (value: number) => Math.sign(value) * Math.round(Math.abs(value));

let serial = 0;
export const glintOf = (at: readonly [number, number]): Touch => ({
  at,
  key: `glint${serial++ % MOST}`,
  seconds: STEP_S * RINGS.length,
  layer: 'over',
  draw({ age, wide, tall, mark }) {
    const step = Math.min(RINGS.length - 1, Math.floor(age / STEP_S));
    const { out, color } = RINGS[step]!;
    // Far out it still goes a character further each time, but no wider than it opens.
    const [cols, rows] = [Math.max(out / wide, step / 2 + 1), Math.max(out / tall, step / 3 + 1)];
    const seen = new Set<string>();
    const count = Math.max(8, Math.round(2.4 * (cols + rows)));
    for (let i = 0; i < count; i++) {
      const turn = i / count;
      const angle = turn * 2 * Math.PI;
      const across = nearest(Math.cos(angle) * cols);
      const down = nearest(Math.sin(angle) * rows);
      const place = `${across} ${down}`;
      if (seen.has(place)) continue;
      seen.add(place);
      mark(STROKES[Math.round(turn * 8) % 4]!, across, down, color, true);
    }
  },
});
