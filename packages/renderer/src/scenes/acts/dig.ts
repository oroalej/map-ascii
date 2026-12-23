import type { HistoryPosition } from '@atlas/shared';
import type { Act } from '../act';
import { noise } from '../noise';
import { person } from '../people';
import { clamp, leanOf, mix, type Ink, type Route, type Stage } from '../stage';

/** Shares of its time: until when they dig, when the river breaks in and has met, when the old bed is full. */
const DUG = 0.5,
  BREAKS = 0.53,
  MEETS = 0.66,
  FILLS = 0.62;
/** How broad the heaps of earth on both sides are, m, and in which colors earth comes. */
const BANK = 9;
const EARTH = [0x6b4a2c, 0x8a5f36, 0xb07c46, 0xd2a064] as const;
const WATER = 0x2e80c8,
  FOAM = 0xeef9ff;
const SPADE = 0xd8dde6;

/** A character of the ground beside a line: how far along it, 0-1, and how far off it, m. */
type Place = { col: number; row: number; along: number; off: number };

/** Every character within `reach` m of a line, worked out anew only when the map has moved. */
const beds = new WeakMap<readonly HistoryPosition[], { key: string; places: readonly Place[] }>();
function bedOf(stage: Stage, path: readonly HistoryPosition[], reach: number) {
  const { cols, rows, wide, tall } = stage;
  const points = path.map((at) => stage.spot(at));
  const key = [cols, rows, wide, reach, ...points[0]!, ...points.at(-1)!].join();
  const known = beds.get(path);
  if (known?.key === key) return known.places;
  const nearest = new Map<number, Place>();
  const lengths = points.slice(1).map((b, i) => Math.hypot(b[0] - points[i]![0], b[1] - points[i]![1])); // prettier-ignore
  const total = lengths.reduce((sum, long) => sum + long, 0) || 1;
  let before = 0;
  lengths.forEach((long, i) => {
    const [a, b] = [points[i]!, points[i + 1]!];
    const [dx, dy] = [(b[0] - a[0]) / (long || 1), (b[1] - a[1]) / (long || 1)];
    const top = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach) / tall)),
      bottom = Math.min(rows - 1, Math.floor((Math.max(a[1], b[1]) + reach) / tall)),
      left = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach) / wide)),
      right = Math.min(cols - 1, Math.floor((Math.max(a[0], b[0]) + reach) / wide));
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++) {
        const [x, y] = [(col + 0.5) * wide - a[0], (row + 0.5) * tall - a[1]];
        const t = clamp(x * dx + y * dy, 0, long);
        const away = Math.hypot(x - dx * t, y - dy * t);
        const at = row * cols + col;
        if (away > reach || Math.abs(nearest.get(at)?.off ?? Infinity) <= away) continue;
        const side = Math.sign(y * dx - x * dy) || 1;
        nearest.set(at, { col, row, along: (before + t) / total, off: away * side });
      }
    before += long;
  });
  const places = [...nearest.values()];
  beds.set(path, { key, places });
  return places;
}

/** How bright a clod is: heaps catch the light on their upper left. */
const earth = (stage: Stage, col: number, row: number, light: number): Ink =>
  EARTH[Math.min(3, Math.floor(clamp(light + (stage.grain(col, row, 11) - 0.5) * 0.5) * 4))]!;

/** Someone with a spade: they drive it in, lift it, and throw what is on it aside. */
function digger(stage: Stage, n: number, x: number, y: number, toward: number) {
  const swing = stage.still ? 0.5 : (stage.time * 0.75 + stage.dice(n, 31)) % 1;
  person(stage, 'worker', n, x, y, toward, { stands: 0 });
  const { wide, tall } = stage;
  const [cos, sin] = [Math.cos(toward), Math.sin(toward)];
  const far = swing < 0.45 ? 2.4 : 1.7;
  stage.mark(x + cos * wide * far, y + sin * tall * far * 0.7, swing < 0.45 ? leanOf(cos, sin) : '/', SPADE); // prettier-ignore
  if (swing < 0.45) return;
  // The clods fly up and over.
  const fly = (swing - 0.45) / 0.55;
  const side = stage.dice(n, 32) < 0.5 ? -1 : 1;
  for (let i = 0; i < 3; i++) {
    const at = clamp(fly * 1.2 - i * 0.12);
    if (at <= 0 || at >= 1) continue;
    const out = side * at * wide * 5;
    stage.mark(
      x + cos * wide * 2 - sin * out,
      y + sin * tall * 2 + cos * out - Math.sin(at * Math.PI) * tall * 1.6,
      i ? '.' : '*',
      EARTH[3],
    );
  }
}

/** The new channel, `time` s after they began: dug from one end, flooded from both. */
function channel(stage: Stage, line: readonly HistoryPosition[], half: number, share: number) {
  const front = (share / DUG) * 1.03;
  const flood = clamp((share - BREAKS) / (MEETS - BREAKS)) * 0.5;
  const settled = clamp((share - MEETS) / 0.3);
  for (const { col, row, along, off } of bedOf(stage, line, half + BANK)) {
    const grain = stage.grain(col, row, 9);
    const away = Math.abs(off) + (grain - 0.5) * stage.wide * 0.7;
    const dug = along < front + (grain - 0.5) * 0.02;
    if (away > half) {
      // Heaps on both sides, which are leveled once the river runs.
      if (!dug || grain < settled * 1.1) continue;
      const light = 0.62 + off * 0.011 - (away - half) * 0.03;
      stage.set(col, row, grain < 0.3 ? '&' : grain < 0.65 ? '%' : '#', earth(stage, col, row, light)); // prettier-ignore
      continue;
    }
    const wet = Math.min(along, 1 - along);
    if (share >= MEETS || (share > BREAKS && wet < flood)) {
      // The map's own river runs here; what is new of it rushes and foams.
      const behind = (flood - wet) * 2;
      const calm = share >= MEETS ? settled : behind * 2.2;
      const rush = noise(along * 60 - Math.sign(0.5 - along) * stage.time * 5, off * 0.35, 3);
      if (rush > 0.35 + calm * 0.65)
        stage.set(col, row, rush > 0.75 ? '%' : rush > 0.55 ? '=' : '~', mix(WATER, FOAM, clamp(rush * 1.3 - calm * 0.6))); // prettier-ignore
      else if (calm < 0.9) stage.set(col, row, grain < 0.5 ? '=' : '~', WATER);
    } else if (share > BREAKS && wet < flood + 0.045) {
      // Its front.
      stage.set(col, row, '@%o*'[Math.floor(stage.grain(col, row, 20 + stage.beat(9)) * 4)]!, FOAM);
    } else if (dug) {
      const wall = away > half - stage.wide * 1.1;
      stage.set(col, row, wall ? '#' : grain < 0.45 ? ':' : grain < 0.8 ? '=' : '%', wall ? EARTH[1] : mix(EARTH[0], 0, 0.25)); // prettier-ignore
    } else {
      // Not a river yet: ground, and pegs where its banks shall be.
      const peg = away > half - stage.wide * 1.2;
      const glyph = peg ? (Math.floor(along * 90) % 4 === 0 ? '|' : '.') : grain < 0.14 ? '"' : grain < 0.3 ? ',' : ' '; // prettier-ignore
      stage.set(col, row, glyph, peg ? 0xb9a980 : 0x3d4a2a);
    }
  }
}

/** The old bed: a river still, until earth is tipped in from one end to the other. */
function oldBed(stage: Stage, path: readonly HistoryPosition[], half: number, share: number) {
  const front = clamp((share - FILLS) / (1 - FILLS)) * 1.04;
  for (const { col, row, along, off } of bedOf(stage, path, half)) {
    const grain = stage.grain(col, row, 13);
    const done = front - along + (grain - 0.5) * 0.03;
    if (done <= 0 || share < FILLS) {
      const edge = half - Math.abs(off) < stage.wide * 0.9;
      const flow = noise(along * 70 - stage.time * (share < BREAKS ? 0.8 : 0.15), off * 0.3, 5);
      stage.set(col, row, edge ? '~' : flow > 0.68 ? '~' : flow > 0.34 ? '=' : '-', mix(WATER, edge ? 0x9fc4dc : flow > 0.75 ? FOAM : WATER, 0.4)); // prettier-ignore
    } else if (done < 0.12) {
      stage.set(col, row, grain < 0.3 ? '&' : grain < 0.7 ? '%' : '#', earth(stage, col, row, 0.85 - done * 3)); // prettier-ignore
    } else if (grain > (done - 0.12) * 2.2)
      stage.set(col, row, grain < 0.5 ? ':' : grain < 0.8 ? '.' : '%', mix(EARTH[1], 0, clamp(done - 0.12))); // prettier-ignore
  }
  return front;
}

/** People one behind the other who carry earth along the filled part, and tip it in at its end. */
function carriers(stage: Stage, route: Route, front: number, half: number, seed: number) {
  const reach = Math.min(front * route.length, half * 7);
  const apart = Math.max(stage.wide * 6, 9);
  const speed = 7;
  for (let n = 0; n * apart < reach; n++) {
    const back = (n * apart + (stage.still ? 0 : -stage.time * speed)) % reach;
    const gone = front * route.length - ((back + reach) % reach);
    const { x, y, angle } = route.after(gone);
    const beside = ((n % 3) - 1) * half * 0.55;
    person(stage, 'porter', seed * 512 + 90 + n, x - Math.sin(angle) * beside, y + Math.cos(angle) * beside, angle, { walks: stage.beat(3.6, n / 7) & 3 }); // prettier-ignore
  }
}

export const dig: Act<'dig'> = (stage, { line, width, seconds, fills }, time, seed) => {
  const half = width / 2;
  const share = clamp(time / seconds);
  if (fills) {
    const front = share < 1 ? oldBed(stage, fills, half, share) : 1;
    if (share > FILLS && share < 1) carriers(stage, stage.route(fills), front, half, seed);
  }
  if (share < 1) channel(stage, line, half, share);
  if (share >= BREAKS) return;
  // They stand where the trench ends, in two rows, and along both its sides.
  const route = stage.route(line);
  const front = clamp(share / DUG) * route.length;
  const apart = Math.max(stage.wide * 4.5, 5);
  const abreast = Math.max(3, Math.floor(width / apart));
  for (let n = 0; n < abreast * 2 + 6; n++) {
    const inRow = n < abreast * 2;
    const back = inRow ? (n < abreast ? 0 : apart * 1.6) : (Math.floor((n - abreast * 2) / 2) + 1.2) * apart * 1.8; // prettier-ignore
    const beside = inRow
      ? ((n % abreast) - (abreast - 1) / 2) * apart
      : (n & 1 ? 1 : -1) * (half - stage.wide * 1.5);
    const { x, y, angle } = route.after(Math.max(0, front - back));
    digger(stage, seed * 512 + n, x - Math.sin(angle) * beside, y + Math.cos(angle) * beside, inRow ? angle : angle + (n & 1 ? 1 : -1) * 1.57); // prettier-ignore
  }
};
