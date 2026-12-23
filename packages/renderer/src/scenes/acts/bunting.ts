/** Strings of small paper flags over a street: each flag flutters, and a gust runs along them. */
import type { Act } from '../act';
import { clamp, dimmed, leanOf, mix, type Ink } from '../stage';

const FLAGS: readonly Ink[] = [0xff5a4a, 0xffd23f, 0x4fb8ff, 0x5fdc7a, 0xffffff, 0xff8ac8];
const STRING: Ink = 0x9a927e;
/** How far a string hangs through in its middle, as a share of its length, and at most, rows. */
const SAG = { share: 0.05, most: 2.5 };
/** Nearer than this many m to a character a flag is a triangle, and else one character. */
const CLOSE = 1.9;
/** Characters of the string for one flag, close by and from afar. */
const EACH = [4, 2] as const;

export const bunting: Act<'bunting'> = (stage, { strings }, time, seed) => {
  const { wide, tall } = stage;
  strings.forEach((path, line) => {
    const route = stage.route(path);
    const middle = route.after(route.length / 2);
    if (!stage.sees(middle.x, middle.y, route.length / 2 + tall * 4)) return;
    const [from, to] = [route.after(0), route.after(route.length)];
    const [across, down] = [Math.abs(to.x - from.x) / wide, Math.abs(to.y - from.y) / tall];
    // One that runs down the screen has its flags on it, not under it.
    const steep = down > across * 0.5;
    const close = !steep && stage.wide < CLOSE;
    const sag = steep ? 0 : Math.min(SAG.most * tall, route.length * SAG.share);
    const steps = Math.max(2, Math.round(Math.max(across, down)));
    const cells = Array.from({ length: steps + 1 }, (_, i) => {
      const share = i / steps;
      const { x, y } = route.after(route.length * share);
      return [Math.floor(x / wide), Math.floor((y + sag * 4 * share * (1 - share)) / tall)] as const; // prettier-ignore
    });
    const lean = steep ? leanOf(to.x - from.x, to.y - from.y) : '-';
    for (const [col, row] of cells) stage.set(col, row, lean, STRING);
    const own = seed * 32 + line;
    const each = EACH[close ? 0 : 1];
    for (let i = each >> 1; i < steps; i += each) {
      const [col, row] = cells[i]!;
      const gust = 0.5 + 0.5 * Math.sin(time * 0.9 - i * 0.12 + own);
      const flaps = Math.sin(time * (4 + 3 * gust) - i * 0.8 + own * 1.9);
      const side = flaps > 0.55 ? 1 : flaps < -0.55 ? -1 : 0;
      const ink = FLAGS[(Math.floor(i / each) + own) % FLAGS.length]!;
      // It catches the light as it turns.
      const color = mix(dimmed(ink, 0.25 * clamp(-flaps)), 0xffffff, 0.3 * clamp(flaps));
      if (steep) stage.set(col, row, side ? 'V' : '#', color);
      else if (close) {
        for (let k = -1; k <= 1; k++) stage.set(col + k, row + 1, '#', color);
        for (let k = -1; k <= 1; k++) stage.clear(col + k, row + 2);
        stage.set(col + side, row + 2, side ? (side > 0 ? '\\' : '/') : 'V', color);
      } else stage.set(col, row + 1, side ? (side > 0 ? '\\' : '/') : 'V', color);
    }
  });
};
