/**
 * Smoke that billows out of a place and drifts off over all else on a steady wind: round heads that
 * grow as they rise, dense where they come out and thinner the older they are, until the map shows through.
 */
import { noise } from './noise';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from './stage';

type Plume = {
  /** Where the `n`th head comes out, which it does at `born` s; none if nothing burns by then. */
  source: (n: number, born: number) => readonly [x: number, y: number] | undefined;
  /** How many heads there are at a time, and how long each lasts, s. */
  heads: number;
  lasts: number;
  /** How far one reaches as it comes out and at the end, m. */
  grows: readonly [number, number];
  /** Where the wind takes it, m/s. */
  drift: readonly [number, number];
  /** 0-1: how thick it is. */
  thick: number;
  /** The light from below, and how far up it reaches, as a share of a head's life. */
  under?: { color: Ink; reach: number };
  color?: Ink;
  tag?: number;
};

/** From dense to thin. */
const BODY = '@8%&%o*:.';
/** Where the light on it comes from: up and to the left, and toward whoever looks. */
const [LX, LY, LZ] = [-0.5, -0.75, 0.43];

/** How far the edge of a head is torn, and what one is too thin to show below. */
const TORN = 0.375;
const THIN = 0.14;
/** Where there is smoke already in this picture. */
let covered = new Uint8Array(0);

export function smoke(stage: Stage, plume: Plume, time: number) {
  const { source, heads, lasts, grows, drift, thick, under, color = 0xc4c6d0, tag = 0 } = plume;
  const { wide, tall } = stage;
  const every = lasts / heads;
  const latest = Math.floor(time / every);
  const shades = under && SHADES(color, under.color);
  const plain = SHADES(color, color);
  if (covered.length < stage.cols * stage.rows) covered = new Uint8Array(stage.cols * stage.rows);
  covered.fill(0);
  // The oldest are the highest, and the farthest off. Whatever comes after lies over them, so that
  // is drawn first, and nothing under it is worked out.
  for (let n = latest; n > latest - heads; n--) {
    const own = ((n % 997) + 997) % 997;
    const age = time - n * every;
    const from = n * every < 0 ? undefined : source(own, n * every);
    if (!from) continue;
    const share = age / lasts;
    // It shoots up at first and slows down as it cools.
    const gone = age * (1.25 - 0.35 * share);
    const sway = (stage.dice(own, 21) - 0.5) * 0.5 + 0.18 * Math.sin(age * 0.7 + own);
    const x = from[0] + (drift[0] - drift[1] * sway) * gone;
    const y = from[1] + (drift[1] + drift[0] * sway) * gone;
    const size = (grows[0] + (grows[1] - grows[0]) * Math.sqrt(share)) * (0.75 + 0.5 * stage.dice(own, 22)); // prettier-ignore
    if (!stage.sees(x, y, size * 1.3)) continue;
    const dense = thick * ease(0, 0.06, share) * (1 - share) ** 0.8;
    if (dense * 1.1 + 0.12 < THIN) continue;
    const lit = under ? (1 - clamp(share / under.reach)) ** 1.5 : 0;
    const [left, right] = [Math.floor((x - size * 1.3) / wide), Math.ceil((x + size * 1.3) / wide)];
    const [top, bottom] = [Math.floor((y - size) / tall), Math.ceil((y + size) / tall)];
    for (let row = Math.max(0, top); row < Math.min(stage.rows, bottom); row++) {
      const v = ((row + 0.5) * tall - y) / size;
      for (let col = Math.max(0, left); col < Math.min(stage.cols, right); col++) {
        if (covered[row * stage.cols + col]) continue;
        const u = ((col + 0.5) * wide - x) / size;
        const far = Math.sqrt(u * u + v * v);
        if (far >= 1 + TORN) continue;
        const rough = noise(u * 2.6 + own * 3.1, v * 2.6 - age * 0.5, tag + 3) - 0.5;
        const off = far + rough * 0.75;
        if (off >= 1) continue;
        const up = Math.sqrt(1 - Math.max(0, off) ** 2);
        const bright = clamp(0.36 + 0.85 * (u * LX + v * LY + up * LZ - 0.2) + rough * 1.1);
        const here = dense * (0.35 + 0.75 * up) + rough * 0.24;
        if (here < THIN) continue;
        covered[row * stage.cols + col] = 1;
        const glyph = BODY[Math.min(BODY.length - 1, Math.floor((1 - clamp(here * 1.15)) * BODY.length))]!; // prettier-ignore
        const shade = Math.round(bright * (TONES - 1));
        const glow = clamp(lit * (0.75 + 0.9 * v) + lit * 0.2);
        stage.set(
          col,
          row,
          glyph,
          under && glow > 0.05 ? shades![Math.round(glow * 7)]![shade]! : plain[0]![shade]!,
          glow > 0.3 ? On.lit | On.over : On.over,
        );
      }
    }
  }
}

/** How many shades of gray a head has. */
const TONES = 12;
const made = new Map<string, readonly (readonly Ink[])[]>();
/** Its shades from dark to bright, for each eighth of the light from below. */
function SHADES(color: Ink, under: Ink) {
  const key = `${color}/${under}`;
  let shades = made.get(key);
  if (!shades)
    made.set(
      key,
      (shades = Array.from({ length: 8 }, (_, glow) =>
        Array.from({ length: TONES }, (_, tone) =>
          mix(
            dimmed(color, 0.82 * (1 - tone / (TONES - 1))),
            dimmed(under, 0.55 * (1 - tone / (TONES - 1))),
            glow / 7,
          ),
        ),
      )),
    );
  return shades;
}
