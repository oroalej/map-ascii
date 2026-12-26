/** The flag on a school's pole as it goes up: from right above it only unfurls, and on a map that leans it climbs. */
import type { WindNow } from '../../life/wind';
import { clamp, mix, On, type Ink, type Stage } from '../../scenes/stage';

/** Of the Philippines, from its upper edge: blue, red, and the white triangle with a golden sun at its pole. */
const BLUE: Ink = 0x5a8cff,
  RED: Ink = 0xf0453c,
  WHITE: Ink = 0xfff6d8,
  ROD: Ink = 0xc8d0de;
/** How long and broad it is drawn, m: larger than it is, or one would look for it. */
const SIZE = [3.4, 1.9] as const;
/** How high the pole is on a map that leans, as the street's own (drawings/poles.ts), and where the flag is hooked on, m. */
const POLE = { high: 9, from: 1.6 } as const;

/** `up`: how far it has risen, 0-1. A click makes it beat, for `pressed` s so far. */
export function raiseFlag(
  stage: Stage,
  x: number,
  y: number,
  up: number,
  wind: WindNow,
  { pressed = Infinity, gale = 0 }: { pressed?: number; gale?: number } = {},
) {
  const { wide, tall, time } = stage;
  if (!stage.sees(x, y, 12)) return;
  const beats = pressed < 2.5 ? 7 : 2.2 + 2.2 * Math.min(1.5, wind.strength) + 3 * gale;
  const [wx, wy] = wind.dir;
  if (stage.stand) {
    const { stick, cloth, relief } = stage.stand;
    relief.at(x, y);
    stick(relief, [x, y, 0], [x, y, POLE.high], ROD, On.land);
    const long = SIZE[0] * (0.45 + 0.55 * clamp(up * 3));
    cloth(relief, { top: POLE.from + (POLE.high - POLE.from) * up, hoist: SIZE[1], long, way: Math.atan2(wy, wx), inks: [BLUE, RED], own: 1, beats, shine: 0.3, on: On.land }); // prettier-ignore
    return;
  }
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  const side = wx < -0.05 ? -1 : 1;
  const full = clamp(Math.round(SIZE[0] / wide), 3, 9);
  // It hangs in folds until it is over their heads.
  const long = Math.max(2, Math.round(full * (0.4 + 0.6 * clamp(up * 1.6))));
  const rows = clamp(Math.round(SIZE[1] / tall), 2, 4);
  stage.whole(x, y, () => {
    for (let r = -1; r <= rows; r++)
      for (let c = 0; c <= long + 1; c++) stage.clear(col + c * side, row + r, On.land);
    for (let c = 1; c <= long; c++) {
      const wave = Math.sin(time * beats - c * 0.9);
      const drop = c > 2 && wave > 0.55 ? 1 : 0;
      for (let r = 0; r < rows; r++) {
        const own = r < rows / 2 ? BLUE : RED;
        const hoist = c === 1 || (c === 2 && rows > 2 && r > 0 && r < rows - 1);
        const glyph = hoist ? (side > 0 ? '>' : '<') : wave > 0 ? '#' : '=';
        stage.set(col + c * side, row + r + drop, glyph, hoist ? WHITE : mix(own, 0xffffff, 0.3 * Math.max(0, wave)), On.land); // prettier-ignore
      }
    }
    for (let r = 0; r < rows; r++) stage.set(col, row + r, '|', ROD, On.land);
    stage.set(col, row + rows, 'o', ROD, On.land);
  });
}

/** The pole of a stormy day, when nobody has put the flag up. */
export function bareRod(stage: Stage, x: number, y: number) {
  if (!stage.stand) return stage.mark(x, y, 'o', ROD, On.land);
  const { stick, relief } = stage.stand;
  relief.at(x, y);
  stick(relief, [x, y, 0], [x, y, POLE.high], ROD, On.land);
}
