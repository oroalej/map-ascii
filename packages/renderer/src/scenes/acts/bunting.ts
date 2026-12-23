/** Strings of small paper flags over a street: each flag flutters, and a gust runs along them. */
import type { Act } from '../act';
import { clamp, dimmed, leanOf, mix, On, type Ink } from '../stage';

const FLAGS: readonly Ink[] = [0xff5a4a, 0xffd23f, 0x4fb8ff, 0x5fdc7a, 0xffffff, 0xff8ac8];
const STRING: Ink = 0x9a927e;
/** m from one flag to the next; they are two characters apart at least, so one sees the string. */
const EACH = 0.7;

export const bunting: Act<'bunting'> = (stage, { strings }, time, seed) => {
  const { wide, tall } = stage;
  strings.forEach((path, line) => {
    const route = stage.route(path);
    const middle = route.after(route.length / 2);
    if (!stage.sees(middle.x, middle.y, route.length / 2)) return;
    const [from, to] = [route.after(0), route.after(route.length)];
    const [across, down] = [Math.abs(to.x - from.x) / wide, Math.abs(to.y - from.y) / tall];
    const steps = Math.max(2, Math.round(Math.max(across, down)));
    const lean = leanOf(to.x - from.x, to.y - from.y);
    const own = seed * 32 + line;
    const each = Math.max(2, Math.round((EACH * steps) / route.length));
    for (let i = 0; i <= steps; i++) {
      const { x, y } = route.after((route.length * i) / steps);
      if (i % each !== each >> 1) {
        stage.mark(x, y, lean, STRING, On.over);
        continue;
      }
      const gust = 0.5 + 0.5 * Math.sin(time * 0.9 - i * 0.12 + own);
      const flaps = Math.sin(time * (4 + 3 * gust) - i * 0.8 + own * 1.9);
      const ink = FLAGS[(Math.floor(i / each) + own) % FLAGS.length]!;
      // From above one sees its edge, and more of it as the wind takes it to one side or the other.
      const glyph = flaps > 0.55 ? 'v' : flaps < -0.55 ? '^' : '#';
      // It catches the light as it turns.
      const color = mix(dimmed(ink, 0.25 * clamp(-flaps)), 0xffffff, 0.3 * clamp(flaps));
      stage.mark(x, y, glyph, color, On.over);
    }
  });
};
