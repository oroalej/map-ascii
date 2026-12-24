/**
 * Dancers of a street-dance festival, in two groups: from above their skirts are rings that turn,
 * and all of them together make rows, wheels and stars, one figure after the other.
 */
import { isGone, isMark, person, roomOf } from '../../../scenes/people';
import { ease, mix, On, type Ink, type Stage } from '../../../scenes/stage';
import { beside, confetti, type Shows } from './kit';

type Spot = readonly [u: number, v: number];
const { PI, cos, sin, floor, hypot } = Math;
/** From one of them to the next in a row, m; how far each group's middle is from the other's half. */
const SPACE = 4,
  GROUP = 11.5;
/** How long they keep a figure, and how long they take to the next, s. */
const KEEPS = 11,
  TURNS = 3;
const YELLOW: Ink = 0xffd23f,
  RED: Ink = 0xff4b3e,
  BLUE: Ink = 0x4b9bff,
  CROWN: Ink = 0xfff2c4;

/** Where the `k`th of `m` is in each figure, from its group's middle, m; `way` is 1 or -1. */
const FIGURES: readonly ((k: number, m: number, time: number, way: number) => Spot)[] = [
  // Rows that sway.
  (k, m, time) => {
    const files = Math.ceil(m / 4);
    const row = k % 4;
    return [
      (floor(k / 4) - (files - 1) / 2) * SPACE + 0.8 * sin(time * 1.6),
      (row - 1.5) * SPACE * 0.92,
    ];
  },
  // One ring in the other, which turn against each other.
  (k, m, time, way) => {
    const inner = Math.round(m * 0.34);
    const inside = k < inner;
    const [of, n, r] = inside ? [inner, k, 3.9] : [m - inner, k - inner, 8.3];
    const a = (n / of) * 2 * PI + (inside ? -0.5 : 0.28) * way * time;
    return [cos(a) * r, sin(a) * r];
  },
  // Rows that go through each other.
  (k, m, time) => {
    const files = Math.ceil(m / 4);
    const row = k % 4;
    return [
      (floor(k / 4) - (files - 1) / 2) * SPACE + (row & 1 ? 1 : -1) * 3.2 * sin(time * 0.9),
      (row - 1.5) * SPACE * 0.92,
    ];
  },
  // The arms of a star that turns.
  (k, m, time, way) => {
    const arms = 5;
    const out = 2.6 + floor(k / arms) * (5.9 / Math.max(1, Math.ceil(m / arms) - 1));
    const a = ((k % arms) / arms) * 2 * PI + way * 0.34 * time + out * 0.09 * way;
    return [cos(a) * out, sin(a) * out];
  },
];

/** A skirt in turn, up close and from farther off, a step for each quarter of a turn. */
const CLOSE = [
    [' .-. ', '(#@#)', " '-' "],
    [' ,-. ', '/#@#)', " '-/ "],
    [' /-, ', '(#@#/', " `-' "],
  ],
  FAR = ['(@)', '/@/', '-@-', '\\@\\'];

/** One of them; `open` 0-1, how wide her skirt flies. */
function dancer(stage: Stage, x: number, y: number, own: number, ink: Ink, open: number) {
  if (!stage.sees(x, y, 4)) return;
  const { wide, tall } = stage;
  const step = stage.beat(3.5, stage.dice(own, 92));
  if (open > 0.05) {
    // The hem flies out in a ring.
    const reach = 1.1 + 1.5 * open;
    const many = wide < 2.2 ? 12 : 6;
    for (let i = 0; i < many; i++) {
      const a = (i / many) * 2 * PI + stage.time * 3;
      stage.mark(x + cos(a) * reach, y + sin(a) * reach, i & 1 ? 'o' : '*', mix(ink, 0xffffff, 0.25 + 0.3 * open), On.lit); // prettier-ignore
    }
  }
  const [col, row] = [floor(x / wide), floor(y / tall)];
  const pale = mix(ink, 0xffffff, 0.35);
  if (wide < 0.9)
    return CLOSE[step % 3]!.forEach((glyphs, down) =>
      [...glyphs].forEach((glyph, over) => {
        if (glyph !== ' ') stage.set(col + over - 2, row + down - 1, glyph, glyph === '@' ? CROWN : glyph === '#' ? ink : pale, On.lit); // prettier-ignore
      }),
    );
  if (wide < 1.4)
    return [...FAR[step & 3]!].forEach((glyph, over) =>
      stage.set(col + over - 1, row, glyph, glyph === '@' ? CROWN : ink, On.lit),
    );
  stage.set(col, row, step & 1 ? '@' : '0', step & 1 ? pale : ink, On.lit);
}

export const dancers: Shows = (stage, show, { frame: { time, night, wind }, since, at }) => {
  const [first] = show.path;
  const [x0, y0] = stage.spot(first!);
  const { count = 36 } = show;
  const half = floor(count / 2);
  const figure = floor(time / KEEPS);
  const goes = ease(KEEPS - TURNS, KEEPS, time - figure * KEEPS);
  const [now, next] = [FIGURES[figure & 3]!, FIGURES[(figure + 1) & 3]!];
  if (stage.sees(x0, y0, 40)) {
    if (night > 0.05) stage.glow(x0, y0, 26, 0xffc880, 0.6 * night);
    if (!isGone(stage)) round(stage, x0, y0);
    drums(stage, x0, y0);
    for (const way of [-1, 1])
      for (let k = 0; k < half; k++) {
        const [a, b] = [now(k, half, time, way), next(k, half, time, way)];
        const [x, y] = [
          x0 + way * GROUP + a[0] + (b[0] - a[0]) * goes,
          y0 + a[1] + (b[1] - a[1]) * goes,
        ];
        const own = (way > 0 ? 64 : 0) + k;
        // From where the click was the skirts open, one after the other.
        const late = since - hypot(x - at[0], y - at[1]) / 11;
        const open = ease(0, 0.35, late) * (1 - ease(3.2, 4.6, late));
        dancer(stage, x, y, own, [YELLOW, RED, YELLOW, BLUE][k & 3]!, open);
      }
    if (since < 5)
      for (const way of [-1, 1])
        confetti(stage, { x: x0 + way * GROUP, y: y0, reach: 12, many: 60, age: since - 0.3, seed: 60 + way }, wind.dir); // prettier-ignore
  }
  return {
    hit: (x, y) => Math.abs(x - x0) < GROUP + 10 && Math.abs(y - y0) < 10,
    heard: first!,
    others: beside(first!, 16, 10),
  };
};

/** Those who beat the drums for them, in a row. */
function drums(stage: Stage, x0: number, y0: number) {
  if (isGone(stage)) return;
  const [wide] = roomOf(stage);
  const apart = Math.max(2.2, wide * 0.9);
  for (let i = -2; i <= 2; i++) {
    const [x, y] = [x0 + i * apart, y0 - 9.6];
    person(stage, 'voyador', 1500 + i, x, y, PI / 2, {
      stands: stage.beat(3, i * 0.2) & 1 ? 9 : 4,
    });
    const struck = (stage.time * 2 + (i & 1) * 0.5) % 1 < 0.3;
    const down = y + Math.max(1.2, stage.tall);
    stage.mark(x, down, '0', struck ? 0xffffff : 0xe8803c, On.lit);
    if (struck) stage.glow(x, down, 3.5, 0xffd890, 0.3);
  }
}

/** Whoever looks on, in two loose rows round three sides of them. */
function round(stage: Stage, x0: number, y0: number) {
  const [wide, tall] = roomOf(stage);
  const each = isMark(stage) ? Math.max(1.4, stage.wide * 1.6) : (wide + tall) / 2;
  const count = Math.min(56, floor((PI * 1.2 * 17) / each));
  for (let n = 0; n < count; n++) {
    const a = -0.1 * PI + (n / count) * 1.2 * PI;
    const out = 1 + 0.1 * (n % 2) + 0.05 * stage.dice(n, 93);
    const [x, y] = [x0 + cos(a) * 23 * out, y0 + sin(a) * 11.2 * out];
    const claps = stage.dice(n, 94) < 0.5;
    person(stage, stage.dice(n, 95) < 0.25 ? 'child' : 'villager', 1600 + n, x, y, Math.atan2(y0 - y, x0 - x), { on: On.land, ...(claps ? { does: 'claps' } : { stands: stage.beat(0.4, n) & 3 }) }); // prettier-ignore
  }
}
