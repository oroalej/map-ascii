/**
 * The men round an image on its way, besides the crowd itself: a chain of men in uniform who ring
 * those that push it (Inquirer 638766), and now and then one who climbs over the shoulders of the
 * others up to it, to touch it or take a flower, and back (Daily Tribune 2026-09-14; tanghal-kultura
 * 2018). How many there are, and where, is illustrative.
 */
import { ease, mix, On, scaleOf, type Ink, type Stage } from '../../scenes/stage';
import { RAINCOATS } from '../weather';

/** The colors of the groups: each wears one shirt. Yellow, white and orange are reported. */
export const SHIRTS: readonly Ink[] = [0xffd23c, 0xf6f2ea, 0xff8a2c, 0xffd23c, 0xf6f2ea];
/** Which of those the ones have on who push the `n`th image. */
export const pushers = (n: number) => SHIRTS[n % 2 ? 0 : 2]!;

/** Which way the street goes, and how far it is to the houses, left and right, m. */
type Street = { angle: number; sides: readonly [number, number] };

/** How far from the middle of it the chain is, along and across, m, and how close they are in it, m. */
const CHAIN = { long: 7.4, broad: 5.6, apart: 1.15 } as const;
const UNIFORMS: readonly Ink[] = [0x6f8a52, 0x5f7a48, 0x6f8a52, 0x7c945c],
  HAIR: Ink = 0x7a5c4c,
  SKIN: Ink = 0xe69e70;

/** Draws them round the place an image is at, as far as the street's `sides` let them; from farther up each is a character. `cover`: how far they have put their capes on, 0-1. */
export function chain(stage: Stage, x: number, y: number, { angle, sides }: Street, cover = 0) {
  if (!stage.sees(x, y, CHAIN.long + 2) || scaleOf(stage) > 3) return;
  const { wide, tall, time } = stage;
  const busts = scaleOf(stage) <= 2;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const count = Math.floor((Math.PI * (CHAIN.long + CHAIN.broad)) / Math.max(CHAIN.apart, wide * 2.2)); // prettier-ignore
  for (let i = 0; i < count; i++) {
    const at = (i / count) * 2 * Math.PI;
    // They are leant on, and lean back.
    const gives = 1 + 0.03 * Math.sin(time * 1.7 + i * 1.3);
    const [u, v] = [
      CHAIN.long * gives * Math.cos(at),
      Math.max(-sides[0] + 0.5, Math.min(sides[1] - 0.5, CHAIN.broad * gives * Math.sin(at))),
    ];
    const [col, row] = [Math.floor((x + u * cos - v * sin) / wide), Math.floor((y + u * sin + v * cos) / tall)]; // prettier-ignore
    // In the rain all of them have the same thin capes over that.
    const coat = mix(UNIFORMS[i & 3]!, RAINCOATS[0]!, stage.dice(i, 93) < cover ? 0.62 : 0);
    const { stand } = stage;
    if (stand) {
      // Their arms hooked into each other, and a cap on.
      const out = stand.relief.stand(col, row).faces(u * cos - v * sin, u * sin + v * cos);
      const looks = { coat, legs: mix(coat, 0, 0.35), hair: HAIR, face: out > 0.2 ? SKIN : undefined, hat: ['_', mix(coat, 0xffffff, 0.25)] as const }; // prettier-ignore
      stand.figure(stand.relief, { ...looks, arms: 'out', on: On.land });
      continue;
    }
    if (!busts) {
      stage.set(col, row, '8', coat, On.land);
      continue;
    }
    stage.set(col, row, '@', HAIR, On.land);
    stage.set(col - 1, row, '8', mix(coat, 0xffffff, 0.12), On.land);
    stage.set(col + 1, row, '8', mix(coat, 0, 0.25), On.land);
  }
}

/** Those who climb: how many at once, from how far to how near, m, and how long one takes, s. */
const CLIMB = { many: 3, from: 8.6, to: 2.5, takes: 17 } as const;
/** How long they are, lying on the hands of the others, m. */
const PARTS = [-0.75, 0, 0.75, 1.5] as const;

/** Draws those on their way to the `n`th image, or back with a flower. */
export function climbers(
  stage: Stage,
  x: number,
  y: number,
  { angle, sides }: Street,
  n: number,
  cover = 0,
) {
  // prettier-ignore
  if (!stage.sees(x, y, CLIMB.from + 2) || scaleOf(stage) > 2) return;
  const { wide, tall, time } = stage;
  for (let i = 0; i < CLIMB.many; i++) {
    const now = time / CLIMB.takes + i / CLIMB.many + n * 0.17;
    const turn = Math.floor(now);
    const age = now - turn;
    const own = stage.dice(turn * 31 + i * 7 + n, 91);
    // From ahead or from behind it, where the street is full.
    const slant = 1.1 * (own - 0.5);
    const leans = Math.max(
      -0.75 * sides[0],
      Math.min(0.75 * sides[1], CLIMB.from * Math.sin(slant)),
    );
    const ahead = (i + turn) & 1 ? -1 : 1;
    const way = angle + Math.atan2(leans, ahead * CLIMB.from * Math.cos(slant));
    // Up by jerks, a moment at the dome, and carried back.
    const near =
      age < 0.6 ? ease(0, 0.45, age + 0.012 * Math.sin(time * 5)) : 1 - ease(0.62, 1, age);
    const off = CLIMB.from + (CLIMB.to - CLIMB.from) * near;
    const back = age > 0.6;
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    // Over the shoulders of the others, and up to its flowers from there.
    const high = 1.7 + 0.9 * near;
    const put = (part: number, glyph: string, ink: Ink, on: number = On.land) => {
      const [px, py] = [x + cos * (off + part), y + sin * (off + part)];
      if (stage.stand) stage.stand.relief.at(px, py).dot(high - 0.12 * part, glyph, ink, on);
      else stage.set(Math.floor(px / wide), Math.floor(py / tall), glyph, ink, on);
    };
    // Nobody climbs in a raincoat: their shirts are wet through.
    const shirt = mix(SHIRTS[Math.floor(own * 97) % 3]!, 0, 0.3 * cover);
    const lies = Math.abs(sin) < 0.4 ? '=' : Math.abs(cos) < 0.4 ? '|' : cos * sin > 0 ? '\\' : '/';
    put(PARTS[3], lies, 0x6f7fa0);
    put(PARTS[2], '8', mix(shirt, 0, 0.2), On.land | On.lit);
    put(PARTS[1], '@', HAIR);
    if (back) put(PARTS[0], '*', 0xffffff, On.land | On.lit);
    else put(PARTS[0], lies === '=' ? '-' : lies, SKIN);
  }
}
