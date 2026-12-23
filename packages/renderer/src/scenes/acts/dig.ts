import type { HistoryPosition } from '@atlas/shared';
import type { Act } from '../act';
import { noise } from '../noise';
import { isGone, isMark, person, roomOf } from '../people';
import { handsOf } from '../ranks';
import { clamp, dimmed, leanOf, mix, type Ink, type Route, type Stage } from '../stage';

/** How fast the river comes in when the dams at both ends are cut through, m/s. */
const RUSHES = 8.5;
/** How long it foams on behind its front, s, and how long until the earth beside it is leveled. */
const CALMS = 9,
  LEVELS = 40;
/** How long before the water comes they climb out, s, and how fast, m/s. */
const WARNED = 11,
  CLIMBS = 2;
/** How broad the heaps of earth on both sides are, m, and in which colors earth comes. */
const BANK = 9;
const EARTH = [0x6b4a2c, 0x8a5f36, 0xb07c46, 0xd2a064] as const;
const WATER = 0x2e80c8,
  FOAM = 0xeef9ff;
const SPADE = 0xd8dde6;
/** m of the cut to a gang on each side of it, and how many of a gang have spades. */
const GANG = 13,
  SPADES = 7;
/** From one to the next of a chain that hands baskets up, m, and how fast those go, m/s. */
const REACH = 2.3,
  HANDS = 1.5;
/** How fast the old bed is filled from its ends, m/s, and how fast earth is carried there, m/s. */
const FILLS = 0.8,
  CARRIES = 1.3;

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

/** How far a clod flies, m. */
const THROWS = 3;
/** Someone with a spade: they drive it in, lift it, and throw what is on it aside. */
function digger(stage: Stage, n: number, x: number, y: number, toward: number) {
  const swing = stage.still ? 0.5 : (stage.time * 0.45 + stage.dice(n, 31)) % 1;
  person(stage, 'villager', n, x, y, toward, { stands: 0 });
  const [cos, sin] = [Math.cos(toward), Math.sin(toward)];
  const [bx, by] = handsOf(stage, x, y, toward, swing < 0.45 ? 1.2 : 0.9);
  if (!isMark(stage)) stage.mark(bx, by, swing < 0.45 ? leanOf(cos, sin) : '=', SPADE); // prettier-ignore
  if (swing < 0.45) return;
  // The clods fly off to one side.
  const at = clamp((swing - 0.45) / 0.5);
  if (at >= 1) return;
  const out = (stage.dice(n, 32) < 0.5 ? -1 : 1) * at * THROWS;
  stage.mark(bx - sin * out, by + cos * out, isMark(stage) ? '.' : '*', EARTH[3]);
}

/** How far the river has come in from each end of the cut, m. */
const floodAt = (time: number, seconds: number) => Math.max(0, time - seconds) * RUSHES;

/** The cut: bare earth in steps down to its middle, then a river that comes in from both ends. */
function channel(
  stage: Stage,
  line: readonly HistoryPosition[],
  half: number,
  long: number,
  time: number,
  seconds: number,
) {
  const flood = floodAt(time, seconds);
  for (const { col, row, along, off } of bedOf(stage, line, half + BANK)) {
    const grain = stage.grain(col, row, 9);
    const away = Math.abs(off) + (grain - 0.5) * stage.wide * 0.7;
    /** How long ago the water got here, s; less than none if it is still to come. */
    const wet = (flood - Math.min(along, 1 - along) * long) / RUSHES;
    if (away > half) {
      // What came out of it lies in heaps on both sides, until they are leveled.
      // The dams at both ends are gone as soon as the river comes in.
      if (grain < (wet / LEVELS) * 1.1 || (wet > 0 && along % 1 === 0)) continue;
      const light = 0.62 + off * 0.011 - (away - half) * 0.03;
      stage.set(col, row, grain < 0.3 ? '&' : grain < 0.65 ? '%' : '#', earth(stage, col, row, light)); // prettier-ignore
    } else if (wet > 0) {
      // The map's own river runs here; what is new of it rushes and foams.
      const calm = wet / CALMS;
      const rush = noise(along * long * 0.2 - Math.sign(0.5 - along) * time * 3, off * 0.35, 3);
      if (rush > 0.35 + calm * 0.65)
        stage.set(col, row, rush > 0.75 ? '%' : rush > 0.55 ? '=' : '~', mix(WATER, FOAM, clamp(rush * 1.3 - calm * 0.6))); // prettier-ignore
      else if (calm < 0.9) stage.set(col, row, grain < 0.5 ? '=' : '~', WATER);
    } else if (wet > -0.6 && time > seconds) {
      // Its front.
      stage.set(col, row, '@%o*'[Math.floor(stage.grain(col, row, 20 + stage.beat(9)) * 4)]!, FOAM);
    } else {
      // Steps along it, each lower one darker; the edge of each catches the light.
      const deep = clamp((half - away) / half) * 3;
      const step = deep % 1 < stage.wide / (half / 3);
      const glyph = step ? '=' : grain < 0.3 ? ':' : grain < 0.5 ? '.' : grain < 0.58 ? '%' : ' ';
      stage.set(col, row, glyph, dimmed(step ? EARTH[1] : EARTH[0], 0.1 + deep * 0.16));
    }
  }
}

/** The gangs in the cut, some with spades, the others a chain that hands baskets of earth up. */
function gangs(
  stage: Stage,
  route: Route,
  half: number,
  time: number,
  seconds: number,
  seed: number,
) {
  // prettier-ignore
  const links = Math.floor((half + BANK * 0.6) / REACH);
  for (let gang = 0; (gang + 0.5) * (GANG / 2) < route.length; gang++) {
    const side = gang & 1 ? 1 : -1;
    const from = (gang + 0.5) * (GANG / 2);
    const spot = route.after(from);
    if (!stage.sees(spot.x, spot.y, half + GANG)) continue;
    const [cos, sin] = [Math.cos(spot.angle), Math.sin(spot.angle)];
    const own = seed * 512 + gang * 32;
    /** Where `on` m along the cut from its middle and `off` m to its side is. */
    const place = (on: number, off: number) => [spot.x + cos * on - sin * side * off, spot.y + sin * on + cos * side * off] as const; // prettier-ignore
    const out = spot.angle + (side * Math.PI) / 2;
    const comes = seconds + Math.min(from, route.length - from) / RUSHES;
    /** How far somebody has climbed by now, and where that takes them: they stay on the bank. */
    const climbed = (n: number) => Math.max(0, time - comes + WARNED - stage.dice(own + n, 41) * 3) * CLIMBS; // prettier-ignore
    const bank = (n: number) => half + 1.5 + stage.dice(own + n, 42) * (BANK - 2);
    const works = climbed(0) <= 0 || stage.still;
    for (let n = 0; n < links; n++) {
      const [at, up] = [1.2 + n * REACH, climbed(n)];
      const off = up ? Math.max(at, Math.min(at + up, bank(n))) : at;
      const there = up > 0 && off >= bank(n);
      const [x, y] = place(up ? Math.min(up / 4, 1) * (stage.dice(own + n, 43) - 0.5) * 6 : 0, off);
      const facing = up ? (there ? out + Math.PI : out) : out + (n & 1 ? 0.5 : -0.5) * Math.PI;
      person(stage, 'villager', own + n, x, y, facing, up && !there ? { walks: stage.beat(3.6, n / 7) & 3 } : {}); // prettier-ignore
    }
    if (works)
      for (let n = 0; n < links; n += 3) {
        const at = (n * REACH + (stage.still ? 0 : time * HANDS)) % (links * REACH);
        const [x, y] = place(0, at + 1.2 + REACH / 2);
        stage.mark(x, y, isMark(stage) ? '*' : '0', EARTH[3]);
      }
    for (let n = links; n < links + SPADES; n++) {
      const up = climbed(n);
      const at = 1 + stage.dice(own + n, 44) * (half - 3);
      const off = Math.max(at, Math.min(at + up, bank(n)));
      const [x, y] = place((stage.dice(own + n, 45) - 0.5) * (GANG - 2), off);
      if (up <= 0) digger(stage, own + n, x, y, spot.angle + stage.dice(own + n, 46) * 2 * Math.PI);
      else if (off < bank(n))
        person(stage, 'villager', own + n, x, y, out, { walks: stage.beat(3.6, n / 7) & 3 }); // prettier-ignore
      else person(stage, 'villager', own + n, x, y, out + Math.PI);
    }
  }
}

/** The old bed: a river until the new one has its water; then it falls dry, and is filled up. */
function oldBed(
  stage: Stage,
  path: readonly HistoryPosition[],
  half: number,
  long: number,
  dry: number,
) {
  // prettier-ignore
  const filled = Math.max(0, dry) * FILLS;
  const left = half * (1 - 0.8 * clamp(dry / 30));
  for (const { col, row, along, off } of bedOf(stage, path, half)) {
    const grain = stage.grain(col, row, 13);
    const away = Math.abs(off) + (grain - 0.5) * stage.wide;
    const tipped = filled - Math.min(along, 1 - along) * long + (grain - 0.5) * 4;
    if (filled > 0 && tipped > 0)
      stage.set(col, row, grain < 0.3 ? '&' : grain < 0.7 ? '%' : '#', earth(stage, col, row, 0.8 - tipped * 0.02)); // prettier-ignore
    else if (away < left) {
      const edge = left - away < stage.wide * 0.9;
      const flow = noise(along * long * 0.23 - (dry > 0 ? 0 : stage.time * 0.8), off * 0.3, 5);
      stage.set(col, row, edge ? '~' : flow > 0.68 ? '~' : flow > 0.34 ? '=' : '-', mix(WATER, edge ? 0x9fc4dc : flow > 0.75 ? FOAM : WATER, 0.4)); // prettier-ignore
    } else stage.set(col, row, grain < 0.4 ? '.' : grain < 0.6 ? ':' : ' ', EARTH[0]);
  }
  return filled;
}

/** People with loads of earth to where the old bed is being filled, from both its ends. */
function carriers(stage: Stage, route: Route, half: number, filled: number, seed: number) {
  const reach = Math.min(filled, half * 6);
  const apart = Math.max(roomOf(stage)[0] * 1.3, 4);
  for (const end of [0, 1])
    for (let n = 0; n * apart < reach; n++) {
      const back = (((n * apart - (stage.still ? 0 : stage.time * CARRIES)) % reach) + reach) % reach; // prettier-ignore
      const gone = filled - back;
      const { x, y, angle } = route.after(end ? route.length - gone : gone);
      const beside = ((n % 3) - 1) * half * 0.55;
      person(stage, 'porter', seed * 512 + 90 + end * 200 + n, x - Math.sin(angle) * beside, y + Math.cos(angle) * beside, angle + end * Math.PI, { walks: stage.beat(3.6, n / 7) & 3 }); // prettier-ignore
    }
}

export const dig: Act<'dig'> = (stage, { line, width, seconds, fills }, time, seed) => {
  const half = width / 2;
  const route = stage.route(line);
  /** Since the water from both ends has met, s. */
  const met = time - seconds - route.length / 2 / RUSHES;
  if (fills) {
    const old = stage.route(fills);
    const filled = Math.min(oldBed(stage, fills, half, old.length, met), old.length / 2);
    if (filled > 0) carriers(stage, old, half, filled, seed);
  }
  if (met < LEVELS) channel(stage, line, half, route.length, time, seconds);
  if (!isGone(stage)) gangs(stage, route, half, time, seconds, seed);
};
