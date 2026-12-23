import type { Act } from '../act';
import { clamp, dimmed, mix, On, type Ink, type Route, type Stage } from '../stage';
import { blast } from '../blast';

/** Their span, m. */
const SPANS = { bomber: 21, fighter: 12 };
/** m/s. */
const CRUISES = 95;
/** How far fighters follow behind each other, and to the side of their way, in spans. */
const FILE = 3,
  WEAVES = 0.3;
/** How far ahead of it a fighter fires, in spans, how many rounds of each gun one sees, and how fast they go by. */
const RANGE = 4,
  ROUNDS = 3,
  FIRES = 3.4;
/** How high it flies, in spans: that is how far off its shadow falls. */
const HIGH = 0.85;
/** Seconds a bomb falls. */
const DROPS = 1.3;

const Part = { none: 0, wing: 1, hull: 2, engine: 3, glass: 4, fin: 5, prop: 6 } as const;
type Looks = Readonly<Record<number, readonly [string, Ink]>>;
const BOMBER: Looks = {
  [Part.wing]: ['#', 0xa9b183],
  [Part.hull]: ['#', 0xd6dcb4],
  [Part.engine]: ['@', 0x7f8568],
  [Part.glass]: ['O', 0x9fdcff],
  [Part.fin]: ['#', 0xc3ca9c],
  [Part.prop]: ['x', 0xf4f7ff],
};
const FIGHTER: Looks = {
  ...BOMBER,
  [Part.wing]: ['#', 0x7f9fdc],
  [Part.hull]: ['#', 0xb4c8f0],
  [Part.engine]: ['@', 0x6a7aa8],
  [Part.fin]: ['#', 0x9ab4ea],
};

/**
 * What of it is `u` ahead of its middle and `v` to the side, in spans: a twin-engined bomber.
 * `fine` is how far a character reaches the way it flies.
 */
function bomberAt(u: number, v: number, fine: number): number {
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

/** The same of a fighter: one engine in its nose, and broad wings with round tips. */
function fighterAt(u: number, v: number, fine: number): number {
  const side = Math.abs(v);
  if (u > 0.36 && u < 0.36 + Math.max(0.04, fine) && side < 0.15) return Part.prop;
  if (u > 0.2 && u < 0.36 && side < 0.075) return Part.engine;
  if (side < 0.062 - 0.05 * clamp(-u * 2) && u > -0.44 && u <= 0.2)
    return u > -0.06 && u < 0.08 ? Part.glass : Part.hull;
  const front = 0.2 - 0.06 * side,
    chord = side > 0.4 ? 0.2 * Math.sqrt(clamp((0.5 - side) * 10)) : 0.27 - 0.17 * side;
  if (side < 0.5 && u < front && u > front - chord) return Part.wing;
  return side < 0.19 && u > -0.43 && u < -0.31 ? Part.fin : Part.none;
}

/** Where in a character it is looked at: what covers most of it is what it shows. */
const LOOKED = [0.2, 0.5, 0.8].flatMap((y) => [0.25, 0.75].map((x) => [x, y] as const));
/** How many of those have to be on a plane, and on one that spans less than so many characters. */
const MOST = 2,
  FEW = 1,
  SMALL = 4;

/** One character of a plane, from the one its middle is on; `u`: how far ahead of it, in spans. */
type Bit = { col: number; row: number; part: number; u: number };
/** Outlines of planes seen from above: they stay the same as long as one keeps its course. */
const outlines = new Map<string, readonly Bit[]>();
function outlineOf(stage: Stage, look: 'bomber' | 'fighter', span: number, angle: number) {
  const { wide, tall } = stage;
  const key = `${look}/${span}/${wide}/${tall}/${angle.toFixed(3)}`;
  const before = outlines.get(key);
  if (before) return before;
  const partAt = look === 'fighter' ? fighterAt : bomberAt;
  const [cos, sin] = [Math.cos(angle) / span, Math.sin(angle) / span];
  const fine = Math.abs(cos) * wide + Math.abs(sin) * tall;
  const reach = span * 0.52;
  const [cols, rows] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
  const counts = new Uint8Array(7);
  const enough = span < SMALL * tall ? FEW : MOST;
  const bits: Bit[] = [];
  for (let row = -rows; row <= rows; row++)
    for (let col = -cols; col <= cols; col++) {
      counts.fill(0);
      let ahead = 0;
      for (const [sx, sy] of LOOKED) {
        const [dx, dy] = [(col + sx) * wide, (row + sy) * tall];
        const u = dx * cos + dy * sin;
        ahead += u / LOOKED.length;
        const part = partAt(u, dy * cos - dx * sin, fine);
        // What is thin still shows.
        counts[part]! += part === Part.prop || part === Part.engine || part === Part.glass ? 2 : 1;
      }
      let most = 0;
      for (let part = 1; part < 7; part++) if (counts[part]! > (most ? counts[most]! : enough)) most = part; // prettier-ignore
      if (most) bits.push({ col, row, part: most, u: ahead });
    }
  // From far up it is still one character.
  if (!bits.length) bits.push({ col: 0, row: 0, part: Part.wing, u: 0 });
  if (outlines.size > 60) outlines.clear();
  outlines.set(key, bits);
  return bits;
}

/** What a fighter fires: rounds that glow, from both wings to where they meet, and what they throw up. */
function strafe(stage: Stage, route: Route, plane: Plane, gone: number, span: number, own: number) {
  const { x, y, angle } = plane;
  const [cos, sin] = [Math.cos(angle) * span, Math.sin(angle) * span];
  const target = route.after(gone + RANGE * span);
  for (const side of [-1, 1]) {
    const [gx, gy] = [x + cos * 0.2 - sin * 0.24 * side, y + sin * 0.2 + cos * 0.24 * side];
    const [dx, dy] = [target.x - gx, target.y - gy];
    const flash = stage.beat(16, own + side) & 1;
    if (flash) stage.mark(gx, gy, '*', 0xfff2b0, On.lit);
    for (let k = 0; k < ROUNDS; k++) {
      const at = (stage.time * FIRES + k / ROUNDS + (side > 0 ? 0.17 : 0)) % 1;
      // A long streak that gets shorter as it goes away.
      stage.line(
        [gx + dx * at, gy + dy * at],
        [gx + dx * Math.min(1, at + 0.13), gy + dy * Math.min(1, at + 0.13)],
        mix(0xfff6c0, 0xff7a30, at),
        { on: On.lit },
      );
    }
  }
  // Dirt flies about where they hit, and settles behind that.
  for (let k = 0; k < 14; k++) {
    const back = k / 14;
    const hit = route.after(gone + RANGE * span - back * span * 1.6);
    const n = (own * 64 + k * 8 + (stage.beat(9, k / 14) & 7)) & 0xffff;
    const aside = (stage.dice(n, 71) - 0.5) * span * 0.34;
    stage.mark(
      hit.x - (sin / span) * aside,
      hit.y + (cos / span) * aside,
      back < 0.25 ? '*' : back < 0.6 ? 'o' : ':',
      mix(0xffe0a0, 0x7a6248, back * 1.4),
      back < 0.25 ? On.lit : 0,
    );
  }
}
type Plane = { x: number; y: number; angle: number };

export const planes: Act<'planes'> = (stage, act, time, seed) => {
  const { path, count, look = 'bomber', bombs = [], radius = 14, speed = CRUISES } = act;
  const fights = look === 'fighter';
  const looks = fights ? FIGHTER : BOMBER;
  const span = SPANS[look];
  const route = stage.route(path);
  /** Where the `n`th one is: behind the first and to the sides of it, like geese, or in a line. */
  const place = (n: number, when: number): Plane => {
    if (fights) {
      const { x, y, angle } = route.after(when * speed - n * FILE * span);
      const beside = Math.sin(when * 1.3 + n * 2.4) * WEAVES * span;
      return { x: x - Math.sin(angle) * beside, y: y + Math.cos(angle) * beside, angle };
    }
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
    if (since >= 0)
      blast(stage, x, y, radius * (0.85 + 0.3 * stage.dice(i, seed + 4)), since, seed * 64 + i * 8);
    const falls = since / DROPS + 1;
    if (falls <= 0 || falls >= 1) return;
    const from = place(by, hit - DROPS);
    // It keeps the plane's speed, and gets smaller the lower it is.
    const [bx, by_] = [from.x + (x - from.x) * falls, from.y + (y - from.y) * falls];
    stage.mark(
      bx - Math.cos(from.angle) * stage.wide,
      by_ - Math.sin(from.angle) * stage.tall,
      falls < 0.6 ? 'o' : '.',
      0x7f8568,
    );
    stage.mark(bx, by_, falls < 0.4 ? '0' : falls < 0.75 ? 'o' : '.', 0xf2f4e4);
  });

  const turning = stage.beat(14);
  // All their rounds go under them.
  if (fights)
    for (let n = 0; n < count; n++) {
      const gone = time * speed - n * FILE * span;
      if (gone + RANGE * span > 0 && gone + RANGE * span < route.length)
        strafe(stage, route, place(n, time), gone, span, seed * 8 + n);
    }
  for (let n = count - 1; n >= 0; n--) {
    const { angle, x, y } = place(n, time);
    const low = span * HIGH;
    if (!stage.sees(x, y, span * 0.52 + low)) continue;
    const bits = outlineOf(stage, look, span, angle);
    // On whole characters, or its outline would never hold still.
    const [left, top] = [Math.round(x / stage.wide), Math.round(y / stage.tall)];
    const [east, south] = [
      left + Math.round((low * 0.6) / stage.wide),
      top + Math.round((low * 0.75) / stage.tall),
    ];
    for (const bit of bits) {
      const [col, row] = [east + bit.col, south + bit.row];
      if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) continue;
      const i = (row * stage.cols + col) * 4 + 3;
      stage.light[i] = stage.light[i]! * 0.22;
      if (!stage.taken(col, row)) stage.set(col, row, '%', 0x3a3e46);
    }
    // It stands clear of what is below it.
    for (const { col, row } of bits)
      for (let i = 0; i < 9; i++) stage.clear(left + col - 1 + (i % 3), top + row - 1 + Math.floor(i / 3)); // prettier-ignore
    for (const bit of bits) {
      const [glyph, ink] = looks[bit.part]!;
      const [col, row] = [left + bit.col, top + bit.row];
      if (bit.part === Part.prop) {
        const turns = 0.4 * ((turning + row) & 1);
        stage.set(col, row, (turning + col) & 1 ? '+' : 'x', mix(ink, 0x8f97a6, turns));
        continue;
      }
      // The edge that faces ahead takes the light, and the wing falls off behind it.
      const light = bit.part === Part.wing ? clamp(0.55 - (bit.u - 0.02) * 4) * 0.42 : 0;
      stage.set(col, row, light > 0.3 ? '=' : glyph, dimmed(ink, light));
    }
  }
};
