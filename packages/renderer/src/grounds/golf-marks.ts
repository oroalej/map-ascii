/** What of golf is drawn in single characters over the picture: clubs, balls and the flags on the greens. */
import type { Spot } from '../fields/land';
import type { Pen } from '../touch/touches';
import { flying, type Hit } from './golf-round';

export const FLAG = {
  /** Up to how much ground a character covers, m, one sees it, and its stick and its cup. */
  far: 4,
  near: 0.8,
  /** How high it hangs, m, how long and high its cloth is, and how often that beats, Hz. */
  high: 2.1,
  long: 0.75,
  cloth: 0.45,
  beats: 1.3,
} as const;
const INK = { flag: 0xff4a3d, dark: 0xc92f2a, stick: 0xf4ead0, cup: 0xd8d4c8, ball: 0xffffff, steel: 0xc9d3dc } as const; // prettier-ignore

/** The character of a line that runs so far east and south, in characters. */
function lineOf(across: number, down: number): string {
  const [x, y] = [Math.abs(across), Math.abs(down)];
  return x > 2 * y ? '-' : y > 2 * x ? '|' : across * down > 0 ? '\\' : '/';
}

/** A swing, s before and after the ball is hit: how far round the club is, turns to the target's side. */
function swung(at: number, putts: boolean): number {
  const [back, through] = putts ? [-0.05, 0.07] : [-0.3, 0.38];
  if (at < -1.1) return 0;
  if (at < -0.35) return back * Math.sin(((at + 1.1) / 0.75) * (Math.PI / 2)) ** 2;
  if (at < 0) return back * (1 - ((at + 0.35) / 0.35) ** 2);
  if (at < 0.4) return through * Math.sin((at / 0.4) * (Math.PI / 2));
  return at < 1.8 ? through : through * Math.max(0, 1 - (at - 1.8) / 0.8);
}

/** A club in the hands of somebody who looks that way, `at` s after they hit the ball. */
export const club =
  ([fx, fy]: Spot, at: number, putts: boolean) =>
  ({ mark, wide, tall }: Pen) => {
    if (wide > 0.75) return;
    const turn = -swung(at, putts) * 2 * Math.PI;
    // Their left is where the ball goes: up the screen for who looks to the right.
    const [x, y] = [fx * Math.cos(turn) - fy * Math.sin(turn), fx * Math.sin(turn) + fy * Math.cos(turn)]; // prettier-ignore
    // The farther round, the higher up it is, and the shorter it looks.
    const raised = Math.min(1, Math.abs(turn) / 2);
    const long = 0.98 - 0.25 * raised;
    const shaft = lineOf(x / wide, y / tall);
    if (wide < 0.36) mark(shaft, (x * 0.62) / wide, (y * 0.62) / tall, INK.steel, false, 0.7 + raised); // prettier-ignore
    mark(wide < 0.36 ? (Math.abs(turn) > 0.5 ? 'o' : ',') : shaft, (x * long) / wide, (y * long) / tall, INK.steel, false, 0.1 + 1.9 * raised); // prettier-ignore
  };

/** A ball where it lies or flies, and its trail for a moment. */
export const flownBall =
  ({ at, up }: { at: Spot; up: number }, hit: Hit | undefined, age: number) =>
  ({ mark, wide, tall }: Pen) => {
    // The higher it is, the nearer the eye.
    mark(up > 4 ? 'o' : wide < 0.4 && !up ? 'o' : '.', 0, 0, INK.ball, false, up);
    if (!hit?.high || age <= 0 || age > hit.flies * 0.8) return;
    for (let i = 1; i < 4; i++) {
      const was = flying(hit, Math.max(0, age - i * 0.09));
      const [x, y] = [(was.at[0] - at[0]) / wide, (was.at[1] - at[1]) / tall];
      if (Math.hypot(x, y) > 0.7) mark('.', x, y, [0xb8c4c8, 0x7f8c92, 0x4f5a60][i - 1]!, false, was.up); // prettier-ignore
    }
  };

/** The flag of a green, in a wind that goes that way: its stick, seen from above as a dot, and the cup by it. */
export const flag =
  ([u, v]: Spot, blows: number, time: number) =>
  ({ mark, wide, tall }: Pen) => {
    const { high, long, cloth, beats, near } = FLAG;
    const point = u < 0 ? '<' : '>';
    if (wide > near) {
      if (wide < 2 * near) mark('=', u < 0 ? 1 : -1, 0, INK.dark, false, high);
      return mark(point, 0, 0, INK.flag, false, high);
    }
    mark('o', 0, 0, INK.cup);
    // Only a map that leans shows more of it than its top.
    for (let up = tall; up < high; up += tall) mark('|', 0, 0, INK.stick, false, up);
    // It hangs down in a calm, and the harder it blows the straighter it is.
    const out = long * (0.45 + 0.55 * Math.min(1, blows * 1.6));
    const parts = Math.max(2, Math.round((out * Math.max(Math.abs(u) / wide, Math.abs(v) / tall)) + 0.5)); // prettier-ignore
    for (let i = 1; i <= parts; i++) {
      const wave = Math.sin(2 * Math.PI * (time * beats - i * 0.31)) * 0.12 * Math.min(1, 0.3 + blows); // prettier-ignore
      const far = (out * i) / parts;
      const last = i === parts;
      mark(last ? point : wave > 0.03 ? '~' : '=', (u * far - v * wave) / wide, (v * far + u * wave) / tall, wave < -0.03 ? INK.dark : INK.flag, false, high - cloth / 2); // prettier-ignore
    }
  };
