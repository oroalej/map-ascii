/**
 * Whatever is larger than a person on a map that leans: solids as large as they are, one line of sight
 * for each character, poles, and the cloth that flies from them.
 */
import type { Dot, Pose } from '../../scenes/crafts';
import { leanOf, mix, type Ink } from '../../scenes/stage';
import type { Relief } from './relief';

/** What a solid is `u` m ahead of its middle, `v` m to its right and `high` m up: nothing, or how it looks there. */
export type Solid = (u: number, v: number, high: number) => Dot | undefined;

/** The most and the fewest steps a line of sight goes down in. */
const STEPS = [8, 40] as const;

/**
 * Draws what is `top` m high and nowhere farther than `reach` m from its middle. A line of sight goes
 * down from over its top, at each step over the ground a little nearer to the middle of the screen,
 * until it meets something. `flats` are how high its level faces are: with a step at each, none is stepped over.
 */
export function solid(
  relief: Relief,
  { x, y, angle }: Pose,
  reach: number,
  top: number,
  of: Solid,
  on = 0,
  flats: readonly number[] = [],
) {
  const { stage } = relief;
  const { wide, tall, cols, rows } = stage;
  const [ox, oy] = relief.seen(x, y, top);
  const [left, right] = [Math.min(x, ox) - reach * 1.2, Math.max(x, ox) + reach * 1.2];
  const [high, low] = [Math.min(y, oy) - reach * 1.2, Math.max(y, oy) + reach * 1.2];
  if (right < 0 || low < 0 || left > stage.width || high > stage.height) return;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // Half a character at a step, so no edge is stepped over.
  const steps = Math.min(STEPS[1], Math.max(STEPS[0], Math.ceil(2 * Math.max(Math.abs(ox - x) / wide, Math.abs(oy - y) / tall)))); // prettier-ignore
  // Of each step how high it is, and where the middle of the screen's line of sight is over the ground.
  const heights = Array.from({ length: steps }, (_, i) => top * (1 - i / steps));
  const downs = [...heights, ...flats]
    .sort((a, b) => b - a)
    .map((up) => {
      const h = up - 0.02;
      const [ax, ay] = relief.under(0, 0, h);
      return { h, ax, ay, share: relief.under(1, 0, h)[0] - ax };
    });
  const from = Math.max(0, Math.floor(left / wide)),
    to = Math.min(cols - 1, Math.ceil(right / wide));
  for (let row = Math.max(0, Math.floor(high / tall)); row <= Math.min(rows - 1, low / tall); row++)
    for (let col = from; col <= to; col++) {
      const [px, py] = [(col + 0.5) * wide, (row + 0.5) * tall];
      for (const { h, ax, ay, share } of downs) {
        const qx = ax + px * share,
          qy = ay + py * share;
        const dx = qx - x,
          dy = qy - y;
        // Most of a line of sight is beside it.
        if (dx * dx + dy * dy > reach * reach) continue;
        const seen = of(dx * cos + dy * sin, dy * cos - dx * sin, h);
        if (!seen) continue;
        relief.at(qx, qy);
        relief.put(col - relief.col, row - relief.row, h, seen[0], seen[1], on);
        break;
      }
    }
}

/** A pole over the foot, from so many m up to so many, leaning as everything does. */
export function pole(relief: Relief, from: number, to: number, ink: Ink, on = 0, glyph?: string) {
  const { wide, tall } = relief.stage;
  const [x, y] = [(relief.col + 0.5) * wide, (relief.row + 0.5) * tall];
  stick(relief, [x, y, from], [x, y, to], ink, on, glyph);
}
/** The same from one place to another, m, and as high up as each is: a pole that is held aslant. */
export function stick(
  relief: Relief,
  [x0, y0, from]: readonly [number, number, number],
  [x1, y1, to]: readonly [number, number, number],
  ink: Ink,
  on = 0,
  glyph?: string,
) {
  const { wide, tall } = relief.stage;
  const { col, row } = relief;
  const [ax, ay] = relief.seen(x0, y0, from),
    [bx, by] = relief.seen(x1, y1, to);
  const [c0, r0] = [Math.floor(ax / wide), Math.floor(ay / tall)];
  const [dc, dr] = [Math.floor(bx / wide) - c0, Math.floor(by / tall) - r0];
  const steps = Math.max(1, Math.abs(dc), Math.abs(dr));
  const seen = glyph ?? (dc || dr ? leanOf(dc * wide, dr * tall) : 'o');
  for (let i = 0; i <= steps; i++)
    relief.put(c0 + Math.round((dc * i) / steps) - col, r0 + Math.round((dr * i) / steps) - row, from + ((to - from) * i) / steps, seen, ink, on); // prettier-ignore
}

export type Cloth = {
  /** Where the end of its pole is, m, if that is not over the foot. */
  at?: readonly [number, number];
  /** How high its upper edge is, how far it hangs from there, and how long it is, m. */
  top: number;
  hoist: number;
  long: number;
  /** Which way it flies from its pole, radians clockwise from the right of the screen. */
  way: number;
  /** Its stripes, from the top. */
  inks: readonly Ink[];
  own: number;
  /** How fast it beats, and how much brighter it is, 0-1. */
  beats: number;
  shine?: number;
  on?: number;
};
/** A flag that flies from a pole over the foot. Its lower edge swings out, so from right above it is still as broad. */
export function cloth(
  relief: Relief,
  { at, top, hoist, long, way, inks, own, beats, shine = 0, on = 0 }: Cloth,
) {
  const { stage, col, row } = relief;
  const { wide, tall, time } = stage;
  const [x, y] = at ?? [(col + 0.5) * wide, (row + 0.5) * tall];
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  const step = 0.7 * Math.min(wide / Math.max(0.3, Math.abs(cos)), tall / Math.max(0.3, Math.abs(sin))); // prettier-ignore
  // To the side that lies nearer to the eye.
  const side = -sin * (x - relief.seen(x, y, top)[0]) + cos * (y - relief.seen(x, y, top)[1]) < 0 ? -1 : 1; // prettier-ignore
  const [ax, ay] = relief.seen(x, y, top),
    [bx, by] = relief.seen(x - side * sin * hoist * 0.6, y + side * cos * hoist * 0.6, top - hoist);
  const down = Math.max(1, Math.round(Math.abs(bx - ax) / wide), Math.round(Math.abs(by - ay) / tall)); // prettier-ignore
  for (let out = wide * 0.6; out <= long; out += step) {
    const wave = Math.sin(time * beats - out * 1.5 + own);
    const sway = 0.3 * wave * Math.min(1, out / 2);
    for (let i = 0; i <= down; i++) {
      const share = i / down;
      const aside = side * share * hoist * 0.6 + sway;
      const high = top - share * hoist;
      const [px, py] = relief.seen(x + cos * out - sin * aside, y + sin * out + cos * aside, high);
      const ink = inks[Math.min(inks.length - 1, Math.floor(share * inks.length))]!;
      const glyph = wave > 0 ? '#' : wave > -0.7 ? '=' : '~';
      relief.put(Math.floor(px / wide) - col, Math.floor(py / tall) - row, high, glyph, mix(ink, wave > 0 ? 0xffffff : 0, 0.22 * Math.abs(wave) + 0.25 * shine), on); // prettier-ignore
    }
  }
}
