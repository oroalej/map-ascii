import type { Act } from '../act';
import { clamp, dimmed, mix, type Ink, type Stage } from '../stage';
import { blast } from '../blast';

/** A bomber's span: what a real one has, m, and the least it takes to know one, in characters. */
const SPAN = 21,
  SEEN = 25;
/** m/s. */
const CRUISES = 95;
/** How high it flies, in spans: that is how far off its shadow falls. */
const HIGH = 0.85;
/** Seconds a bomb falls. */
const DROPS = 1.3;

const Part = { none: 0, wing: 1, hull: 2, engine: 3, glass: 4, fin: 5, prop: 6 } as const;
const LOOKS: Readonly<Record<number, readonly [string, Ink]>> = {
  [Part.wing]: ['#', 0xa9b183],
  [Part.hull]: ['#', 0xd6dcb4],
  [Part.engine]: ['@', 0x7f8568],
  [Part.glass]: ['O', 0x9fdcff],
  [Part.fin]: ['#', 0xc3ca9c],
  [Part.prop]: ['x', 0xf4f7ff],
};

/**
 * What of it is `u` ahead of its middle and `v` to the side, in spans: a twin-engined bomber.
 * `fine` is how far a character reaches the way it flies.
 */
function partAt(u: number, v: number, fine: number): number {
  const side = Math.abs(v);
  // Its propellers turn ahead of the engines.
  if (u > 0.215 && u < 0.215 + Math.max(0.03, fine) && Math.abs(side - 0.165) < 0.08)
    return Part.prop;
  if (
    side < 0.05 * (u > 0.26 ? 1 - (u - 0.26) * 3 : u < -0.1 ? 1 + (u + 0.1) * 1.3 : 1) &&
    u > -0.4 &&
    u < 0.41
  )
    // prettier-ignore
    return u > 0.33 || (u > 0.2 && u < 0.27) ? Part.glass : Part.hull;
  if (Math.abs(side - 0.165) < 0.036 && u > -0.07 && u < 0.215) return Part.engine;
  const front = 0.15 - 0.08 * side,
    chord = 0.22 - 0.2 * side;
  if (side < 0.5 && u < front && u > front - chord) return Part.wing;
  if (Math.abs(side - 0.17) < 0.03 && u > -0.42 && u < -0.27) return Part.fin;
  return side < 0.17 && u > -0.39 && u < -0.29 ? Part.fin : Part.none;
}

/** Where in a character it is looked at: what covers most of it is what it shows. */
const LOOKED = [0.2, 0.5, 0.8].flatMap((y) => [0.25, 0.75].map((x) => [x, y] as const));

/** For each character that a plane covers, seen from above, what of it that shows. */
function over(
  stage: Stage,
  x: number,
  y: number,
  span: number,
  angle: number,
  draw: (col: number, row: number, part: number, u: number) => void,
) {
  const fine = (Math.abs(Math.cos(angle)) * stage.wide + Math.abs(Math.sin(angle)) * stage.tall) / span; // prettier-ignore
  const reach = span * 0.52;
  if (!stage.sees(x, y, reach)) return;
  const { wide, tall } = stage;
  const [cos, sin] = [Math.cos(angle) / span, Math.sin(angle) / span];
  const counts = new Uint8Array(7);
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) continue;
      counts.fill(0);
      let ahead = 0;
      for (const [sx, sy] of LOOKED) {
        const dx = (col + sx) * wide - x,
          dy = (row + sy) * tall - y;
        const u = dx * cos + dy * sin;
        ahead += u / LOOKED.length;
        const part = partAt(u, dy * cos - dx * sin, fine);
        // What is thin still shows.
        counts[part]! += part === Part.prop || part === Part.engine || part === Part.glass ? 2 : 1;
      }
      let most = 0;
      for (let part = 1; part < 7; part++) if (counts[part]! > (most ? counts[most]! : 2)) most = part; // prettier-ignore
      if (most) draw(col, row, most, ahead);
    }
}

export const planes: Act<'planes'> = (stage, act, time, seed) => {
  const { path, count, bombs = [], radius = 14, speed = CRUISES } = act;
  const span = Math.max(SPAN, SEEN * stage.wide);
  const route = stage.route(path);
  /** Where the `n`th one is: behind the first and to the sides of it, like geese. */
  const place = (n: number, when: number) => {
    const rank = Math.ceil(n / 2);
    const { x, y, angle } = route.after(when * speed - rank * span * 0.85);
    const beside = (n & 1 ? 1 : -1) * rank * span * 1.05 + Math.sin(when * 0.9 + n * 2) * span * 0.02; // prettier-ignore
    return { x: x - Math.sin(angle) * beside, y: y + Math.cos(angle) * beside, angle };
  };

  bombs.forEach((bomb, i) => {
    const [x, y] = stage.spot(bomb);
    // The one that comes over closest has dropped it.
    let [near, hit, by] = [Infinity, 0, 0];
    for (let n = 0; n < count; n++)
      for (let step = 0; step <= 60; step++) {
        const when = (step / 60) * (route.length / speed + 2);
        const plane = place(n, when);
        const off = Math.hypot(plane.x - x, plane.y - y);
        if (off < near) [near, hit, by] = [off, when, n];
      }
    hit += 0.25 + 0.2 * stage.dice(i, seed + 3);
    const since = time - hit;
    if (since >= 0) blast(stage, x, y, radius * (0.85 + 0.3 * stage.dice(i, seed + 4)), since, seed * 64 + i * 8); // prettier-ignore
    const falls = since / DROPS + 1;
    if (falls <= 0 || falls >= 1) return;
    const from = place(by, hit - DROPS);
    // It keeps the plane's speed, and gets smaller the lower it is.
    const [bx, by_] = [from.x + (x - from.x) * falls, from.y + (y - from.y) * falls];
    stage.mark(bx - Math.cos(from.angle) * stage.wide, by_ - Math.sin(from.angle) * stage.tall, falls < 0.6 ? 'o' : '.', 0x7f8568); // prettier-ignore
    stage.mark(bx, by_, falls < 0.4 ? '0' : falls < 0.75 ? 'o' : '.', 0xf2f4e4);
  });

  const turning = stage.beat(14);
  for (let n = count - 1; n >= 0; n--) {
    const { angle, ...real } = place(n, time);
    // On whole characters, or its outline would never hold still.
    const x = Math.round(real.x / stage.wide) * stage.wide,
      y = Math.round(real.y / stage.tall) * stage.tall;
    const low = span * HIGH;
    over(
      stage,
      x + Math.round((low * 0.6) / stage.wide) * stage.wide,
      y + Math.round((low * 0.75) / stage.tall) * stage.tall,
      span,
      angle,
      (col, row) => {
        const i = (row * stage.cols + col) * 4 + 3;
        stage.light[i] = stage.light[i]! * 0.22;
        if (!stage.taken(col, row)) stage.set(col, row, '%', 0x3a3e46);
      },
    );
    // It stands clear of what is below it.
    over(stage, x, y, span, angle, (col, row) => {
      for (let i = 0; i < 9; i++) stage.clear(col - 1 + (i % 3), row - 1 + Math.floor(i / 3));
    });
    over(stage, x, y, span, angle, (col, row, part, u) => {
      const [glyph, ink] = LOOKS[part]!;
      if (part === Part.prop) {
        stage.set(
          col,
          row,
          (turning + col) & 1 ? '+' : 'x',
          mix(ink, 0x8f97a6, 0.4 * ((turning + row) & 1)),
        );
        return;
      }
      // The edge that faces ahead takes the light, and the wing falls off behind it.
      const light = part === Part.wing ? clamp(0.55 - (u - 0.02) * 4) * 0.42 : 0;
      stage.set(col, row, part === Part.wing && light > 0.3 ? '=' : glyph, dimmed(ink, light));
    });
  }
};
