/**
 * A burning house from the side, on a map that leans (SPEC.md §3 "Tilt"): fire breaks out of one window
 * after the other, climbs up the wall to the next floor and over the eaves, lights the wall round it,
 * and leaves soot over every window it came out of. Which character lies where on a wall is the way
 * back of the lean (tilt.ts), so all of it stays on the wall however the map is moved.
 */
import { sample } from '../life/exhaust';
import type { Meters } from '../life/sky';
import { clamp } from '../math';
import { noise } from '../scenes/noise';
import { growthAt, raisedOf, type Tilt, TILT } from '../tilt';
import type { Blaze, House } from './blaze';
import { type Cells, mixed, Over } from './cells';
import { BANDS, burnedAt, FLAMES } from './flames';
import type { View } from './view';
import { WATER } from './water';

export const WALLS = {
  /** So high is a floor, m, and so far apart are its windows, or so many characters at least. */
  floor: 3,
  apart: [2.7, 4.5],
  /** A window, from its sill to its top, as shares of its floor; and how wide it is, m, or so many characters. */
  sill: 0.32,
  top: 0.76,
  wide: [1.3, 1.8],
  /** The fire is at the first window once it has got so far (flames.ts `front`), a floor up so much later, and beside it by so much for the whole of the wall. */
  first: 0.16,
  up: 0.24,
  aside: 0.45,
  /** It takes so much of its way to come out of it in full. */
  takes: 0.16,
  /** How far flames reach over a window, m, at its weakest and at its worst; and over the eaves. */
  reach: [0.7, 3.4],
  over: 1.1,
  /** How far its light falls on the wall, m; and how far up the soot goes, m. */
  lit: 1.9,
  soot: 2.6,
  /** How high up the water hits, as a share of the wall, and how wide it runs down, m. */
  hit: 0.55,
  runs: 1.1,
  /** What is seen so much nearer to the middle than the wall is another house in front of it, m, or so many characters. */
  before: [1.2, 1.3],
} as const;
/** Its flames shine through the smoke before them. */
const THROUGH = Over.steam - 0.05;
const TAGS = { first: 61, late: 62, burns: 63 } as const;
const SOOT = [0x2c2521, 0x3a312b, 0x4b4038] as const,
  LIT = [0x7a3414, 0xb4501a, 0xf08a34] as const,
  HOLE = 0x33241d,
  WET = [0x2f80d2, 0x86ccff] as const;

/** One wall that is seen: from a to b, m from the middle of the house, and which way it looks. */
export type Wall = { nth: number; a: Meters; along: Meters; out: Meters; long: number };
/** What is seen of the house from the middle of the screen, which is `from` m west and north of it. */
export type Stand = {
  tilt: Tilt;
  from: Meters;
  /** Where whatever shows there stands, m from the middle of the screen, if it is a building. */
  seen?: ((at: Meters) => Meters | undefined) | undefined;
};

const lengths = new WeakMap<House, Wall[]>();
/** All walls of a house, whichever way round its outline goes. */
function wallsOf(house: House): readonly Wall[] {
  let walls = lengths.get(house);
  if (walls) return walls;
  const { ring } = house;
  const next = (i: number) => ring[(i + 1) % ring.length]!;
  const turns = Math.sign(
    ring.reduce((sum, [x, y], i) => sum + x * next(i)[1] - next(i)[0] * y, 0),
  );
  walls = ring.flatMap((a, nth): Wall[] => {
    const b = next(nth);
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (long < 0.5) return [];
    const along: Meters = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    return [{ nth, a, along, long, out: [along[1] * turns, -along[0] * turns] }];
  });
  lengths.set(house, walls);
  return walls;
}
/** Those that face the middle of the screen: the house leans away from it. */
export const facing = (house: House, [x, y]: Meters) =>
  wallsOf(house).filter(({ a, out }) => (x + a[0]) * out[0] + (y + a[1]) * out[1] < -0.3);

/** How high up a wall counts as so high (tilt.ts `raisedOf` turned round), m. */
export function heightOf(raised: number): number {
  const [more, soon] = TILT.walls;
  const by = TILT.relief * soon + more - raised;
  return (Math.sqrt(by * by + 4 * TILT.relief * soon * raised) - by) / (2 * TILT.relief);
}

/** Where something so high up on a wall is seen, m from the middle of the house on the ground. */
export function seenOn({ a, along }: Wall, { tilt, from }: Stand, u: number, high: number): Meters {
  const by = growthAt(tilt, raisedOf(high));
  const [x, y] = [from[0] + a[0] + along[0] * u, from[1] + a[1] + along[1] * u];
  return [x * by - from[0], y * by - from[1]];
}

/** Which wall the water from there comes down on, and where on it, m along it and up; the roof gets it where none looks that way. */
export function hitOf(house: House, stand: Stand, from: Meters, to: Meters) {
  let best: { wall: Wall; u: number; high: number; far: number } | undefined;
  for (const wall of facing(house, stand.from)) {
    const { a, along, out, long } = wall;
    const [x, y] = [from[0] - a[0], from[1] - a[1]];
    if (x * out[0] + y * out[1] < 0.5) continue;
    const u = (to[0] - a[0]) * along[0] + (to[1] - a[1]) * along[1];
    const on = Math.min(long - 0.5, Math.max(0.5, u));
    const far = Math.hypot(x - along[0] * on, y - along[1] * on);
    if (far < (best?.far ?? Infinity)) best = { wall, u: on, high: WALLS.hit * house.high, far };
  }
  return best;
}
export type Hit = NonNullable<ReturnType<typeof hitOf>>;

/** A character on a wall: how far along it is, and how high up, m; and left to chance, always the same there. */
type Spot = { col: number; row: number; u: number; h: number; dice: number };
type Window = { u: number; sill: number; top: number; late: number; own: number };

/** The windows that burn, and how far the fire has to get for each. */
function windowsOf({ long, nth }: Wall, { seed, house: { high } }: Blaze, wide: number): Window[] {
  const columns = Math.max(1, Math.floor(long / Math.max(WALLS.apart[0], WALLS.apart[1] * wide)));
  const floors = Math.max(1, Math.round(high / WALLS.floor));
  const own = (n: number, tag: number) => sample(seed + 97 * nth, n, tag);
  const first = Math.floor(own(0, TAGS.first) * columns);
  return Array.from({ length: columns * floors }, (_, n): Window => {
    const [column, floor] = [n % columns, Math.floor(n / columns)];
    const each = high / floors;
    const late =
      WALLS.first + WALLS.up * floor + (WALLS.aside * Math.abs(column - first)) / columns +
      0.08 * own(n, TAGS.late); // prettier-ignore
    return {
      u: ((column + 0.5) * long) / columns,
      sill: each * (floor + WALLS.sill),
      top: each * (floor + WALLS.top),
      late,
      own: own(n, TAGS.burns),
    };
  });
}

/** How far each fire had got at its worst: the soot stays. */
const worst = new WeakMap<Blaze, number>();

/** `cells` are counted from the middle of the house on the ground; `off` is how far they are out of it, m. */
export function drawWalls(
  cells: Cells,
  blaze: Blaze,
  view: View,
  stand: Stand,
  off: Meters,
  hits: readonly Hit[],
) {
  // prettier-ignore
  const { house, heat, burnt, faded, out } = blaze;
  if (heat <= 0 && burnt <= 0) return;
  const now = burnedAt(blaze, view, view.time);
  const front = out === undefined ? now.front : burnt;
  const most = Math.max(worst.get(blaze) ?? burnt + (out === undefined ? 0 : 0.2), front);
  worst.set(blaze, most);
  const { wide, tall } = cells;
  for (const wall of facing(house, stand.from)) {
    const windows = windowsOf(wall, blaze, wide).filter(({ late }) => late < most);
    const wet = hits.filter((hit) => hit.wall.nth === wall.nth);
    if (!windows.length && !wet.length) continue;
    const width = Math.max(WALLS.wide[0], WALLS.wide[1] * wide);
    for (const spot of spotsOn(wall, house.high, cells, stand, off)) {
      runsDown(cells, spot, wet, view);
      if ((spot.dice * 61) % 1 < faded) continue;
      burnsOn(cells, spot, { windows, width, most, high: house.high, wall, tall }, blaze, view);
    }
  }
}

/** Every character that shows a wall, up to a little over its eaves, unless another house is before it. */
function* spotsOn(
  wall: Wall,
  high: number,
  { wide, tall, sees }: Cells,
  stand: Stand,
  off: Meters,
): Generator<Spot> {
  // prettier-ignore
  const { a, along, out, long, nth } = wall;
  const { tilt, from, seen } = stand;
  const corners = [0, long].flatMap((u) =>
    [0, high + WALLS.over].map((h) => seenOn(wall, stand, u, h)),
  );
  const span = (axis: 0 | 1, each: number) => {
    const all = corners.map((at) => (at[axis] - off[axis]) / each);
    return [Math.floor(Math.min(...all)), Math.ceil(Math.max(...all))] as const;
  };
  const [[left, right], [top, bottom]] = [span(0, wide), span(1, tall)];
  const [ax, ay] = [from[0] + a[0], from[1] + a[1]];
  // How far the wall's line is from the middle of the screen.
  const away = ax * out[0] + ay * out[1];
  const clear = Math.max(WALLS.before[0], WALLS.before[1] * tall);
  for (let row = top; row <= bottom; row++)
    for (let col = left; col <= right; col++) {
      if (!sees(col, row)) continue;
      const [x, y] = [from[0] + off[0] + col * wide, from[1] + off[1] + row * tall];
      const toward = x * out[0] + y * out[1];
      if (toward >= -1e-3) continue;
      // The line of sight to it comes by the wall's foot at such a share of its way.
      const share = away / toward;
      if (share > 1 || share < 1 - TILT.most) continue;
      const [fx, fy] = [x * share, y * share];
      const u = (fx - ax) * along[0] + (fy - ay) * along[1];
      if (u < 0 || u > long) continue;
      const h = heightOf((1 - share) / tilt.each);
      if (h > high + WALLS.over) continue;
      const foot = seen?.([x, y]);
      if (foot && Math.hypot(...foot) < Math.hypot(fx, fy) - clear) continue;
      yield { col, row, u, h, dice: sample(nth * 512 + Math.floor(u * 4), Math.floor(h * 6), 64) };
    }
}

type On = { windows: readonly Window[]; width: number; most: number; high: number; wall: Wall; tall: number }; // prettier-ignore
function burnsOn(cells: Cells, spot: Spot, on: On, blaze: Blaze, view: View) {
  const { col, row, u, h, dice } = spot;
  const { windows, width, most, high, wall } = on;
  const { beat, licks, runs } = FLAMES;
  // Each settles anew only every so often what burns there, as on the roof (flames.ts).
  const phase = 0.6 * dice - (0.4 * h) / (runs * beat);
  const held = (Math.floor(view.time / beat + phase) - phase) * beat;
  const was = burnedAt(blaze, view, held);
  const sways = (view.lean[0] * wall.along[0] + view.lean[1] * wall.along[1]) * 0.7;
  let hot = -Infinity,
    glow = 0,
    black = 0,
    hole = false;
  for (const { u: at, sill, top, late, own } of windows) {
    const aside = Math.abs(u - at);
    if (aside > 4 * width) continue;
    const within = aside <= width / 2 && h >= sill && h <= top;
    hole ||= within;
    const up = h - top;
    if (up > -0.2 && h <= high) {
      const climbs = up / WALLS.soot,
        broad = (width / 2) * (1.1 + 1.1 * clamp(climbs));
      const sooty = clamp((most - late) / WALLS.takes) * (1.15 - climbs) - 0.7 * Math.max(0, aside / broad - 0.6); // prettier-ignore
      black = Math.max(black, sooty);
    }
    const strength = was.heat > 0 ? clamp((was.front - late) / WALLS.takes) * was.vigor : 0;
    if (strength <= 0) continue;
    const rough =
      0.7 * noise(1.5 * (h - held * runs) + 99, (1.6 * u) / width + 99, Math.floor(own * 31)) +
      0.3 * noise(3.4 * (h - held * runs) + 99, 3.4 * u + 99, 5);
    if (within) hot = Math.max(hot, 0.3 + 0.35 * strength + 0.7 * (rough - 0.4));
    else if (up > 0) {
      const climbs =
        up / (WALLS.reach[0] + (WALLS.reach[1] - WALLS.reach[0]) * strength * was.heat);
      // It is drawn in as it climbs, and leans with the wind.
      const half = (width / 2) * (1.25 - 0.6 * climbs);
      const off = Math.abs(u - at - sways * climbs) / half;
      if (climbs < 1.4) hot = Math.max(hot, 0.62 + 0.2 * strength - 0.62 * climbs - 0.55 * Math.max(0, off - 0.55) + 1.1 * (rough - 0.5)); // prettier-ignore
    }
    glow = Math.max(glow, strength * (1 - Math.hypot(aside, 0.7 * (h - top)) / (WALLS.lit + width / 2))); // prettier-ignore
  }
  const band = BANDS.find(([least]) => hot > least);
  if (band) {
    const shapes = band[1] || '(|)|';
    cells.set(col, row, shapes[Math.floor(view.time * licks + 4 * dice + 0.8 * h) & 3]!, band[2], THROUGH, true); // prettier-ignore
  } else if (h > high) return;
  else if (hole) cells.set(col, row, was.glows > (dice * 31) % 1 && blaze.heat > 0 ? '%' : ':', was.heat > 0 ? LIT[0] : HOLE, Over.ember, was.heat > 0); // prettier-ignore
  else if (black > 0.15 + 0.3 * dice)
    cells.set(col, row, black > 0.8 ? '#' : black > 0.55 ? '%' : ':', SOOT[Math.floor(((dice * 17) % 1) * SOOT.length)]!, Over.ash); // prettier-ignore
  else if (glow > 0.15 + 0.7 * dice)
    cells.set(col, row, glow > 0.6 ? '+' : glow > 0.35 ? ':' : "'", mixed(LIT[0], glow > 0.5 ? LIT[2] : LIT[1], clamp(1.4 * glow)), Over.ash, true); // prettier-ignore
}

/** What the hoses throw at it runs down the wall. */
function runsDown(
  cells: Cells,
  { col, row, u, h, dice }: Spot,
  hits: readonly Hit[],
  { time }: View,
) {
  // prettier-ignore
  for (const { u: at, high } of hits) {
    const aside = Math.abs(u - at) / (WALLS.runs * (1 + 0.4 * (1 - h / high)));
    if (h > high || aside > 0.5 + 0.5 * dice) continue;
    const on = WATER.beat * 0.8 * time + 0.5 * h + 0.3 * dice;
    const bright = 1 - (on - Math.floor(on));
    cells.set(col, row, bright > 0.6 ? '|' : bright > 0.3 ? ':' : "'", mixed(WET[0], WET[1], bright), Over.water, true); // prettier-ignore
  }
}
