/**
 * What hangs over the streets for a feast: row upon row of small flags that flutter as the wind goes
 * along them, and arches of lamps from kerb to kerb. A click sends a gust through all of it.
 */
import { selectBuntingRows } from '../../life/bunting-junctions';
import type { StreetFixture } from '../../life/fixtures';
import { isSeasonalFixture } from '../../life/seasonal';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveBubble } from '../bubbles';
import type { FestiveClick, FestiveFrame, FestiveSound, LngLat } from '../types';
import { groundOf } from './lanes';
import { STAYS } from './says';

/** A feast's own red and yellow, what else a fiesta hangs up, and Christmas. */
const FEAST: readonly Ink[] = [0xff4b3e, 0xffd23f],
  FIESTA: readonly Ink[] = [0xff4b3e, 0xffd23f, 0x4b9bff, 0xfff4e0],
  CHRISTMAS: readonly (readonly Ink[])[] = [[0xff4b3e, 0xfff4e0], [0xffd23f, 0xfff4e0], [0x4fd66a, 0xfff4e0], [0xffd23f, 0xfff4e0]]; // prettier-ignore
const STRING: Ink = 0x8d8672;
/** While an event is on they stay back, so that whoever goes under them stands out. */
const BACK = new Map([FEAST, FIESTA].map((inks) => [inks, inks.map((ink) => dimmed(ink, 0.45))]));
/** Rows are left out where they would be closer than so many characters down, and across. */
const ROOM = [1.9, 3.4] as const;
/** A lone row is one of three so far apart, m. */
const THREE = 2.8;
/** From where on a character is about as broad as a street, m. */
const HIGH = 2.5;
/** Every so many rows of a street there is an arch of lamps. */
const ARCH = 14;
const isArch = (k: number) => k % ARCH === ARCH >> 1;
/** A gust: how fast it goes, m/s, how far, m, how long it lasts at a place, and its confetti, s. */
const GUST = { fast: 26, far: 240, lasts: 2.4, falls: 4.2 } as const;
const SCRAPS = "*'`,.";

type Row = {
  from: LngLat;
  to: LngLat;
  middle: LngLat;
  /** Which way it goes, east and south, of a length of 1. */
  goes: readonly [number, number];
  /** Which it is of its street's, and how far the next one is, m; 0 where it hangs alone. */
  k: number;
  apart: number;
  seed: number;
  feast: boolean;
};
const UNIT = 111_319.49;
const metersFrom = ([lng, lat]: LngLat, [a, b]: LngLat) =>
  Math.hypot((a - lng) * UNIT * Math.cos((lat * Math.PI) / 180), (b - lat) * UNIT);

const rowsOf = new WeakMap<readonly StreetFixture[], readonly Row[]>();
/** The rows that hang, but for those that would run into others where streets cross. */
function rowsIn(fixtures: readonly StreetFixture[]): readonly Row[] {
  let rows = rowsOf.get(fixtures);
  if (rows) return rows;
  const all = fixtures.filter(isSeasonalFixture);
  const [first] = all.flatMap((fixture) =>
    fixture.kind === 'season-bunting' ? [fixture.from] : [],
  );
  const middle = { key: '', style: '', half: [0, 0], angle: 0, seed: 0, at: first ?? [0, 0] } as const; // prettier-ignore
  const hung = selectBuntingRows(all, { toCell: (lng, lat) => [...groundOf(middle, [lng, lat])] });
  const street = new Map<string, Row>();
  rows = [...hung.keys()].map((row) => {
    const { id, from, to, style } = row;
    const cut = id.lastIndexOf('/');
    const k = style ? Number(id.slice(cut + 1)) || 0 : 0;
    const [dx, dy] = groundOf({ ...middle, at: from }, to);
    const long = Math.hypot(dx, dy) || 1;
    const out: Row = {
      goes: [dx / long, dy / long],
      ...{ from, to, middle: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2] },
      ...{ k, apart: 0, feast: !!style, seed: 'seed' in row ? Number(row.seed) : k },
    };
    if (style) {
      const before = street.get(id.slice(0, cut));
      if (before) out.apart = before.apart || metersFrom(before.middle, out.middle) / Math.max(1, Math.abs(k - before.k)); // prettier-ignore
      if (before && !before.apart) before.apart = out.apart;
      street.set(id.slice(0, cut), before ?? out);
    }
    return out;
  });
  rowsOf.set(fixtures, rows);
  return rows;
}

/** A feast's flags hang in the lamps' light; by night Christmas has its garlands instead. */
const isBare = ({ season, night }: FestiveFrame) => !season?.bunting?.corridors && night > 0.5;

export class Banderitas {
  private gusts: { at: LngLat; from: number; own: number }[] = [];
  private own = 0;

  draw(stage: Stage, frame: FestiveFrame) {
    const { time, night, wind, bounds, season, fixtures } = frame;
    this.gusts = this.gusts.filter(({ from }) => time - from < GUST.far / GUST.fast + GUST.falls);
    const feast = !!season?.bunting?.corridors;
    // From high up a street is a character or two broad: an event has it to itself.
    if (isBare(frame) || (frame.event && stage.wide > HIGH)) return;
    const [west, south, east, north] = bounds;
    const [px, py] = [20 / (UNIT * Math.cos((north * Math.PI) / 180)), 20 / UNIT];
    const arches: (readonly [number, number])[][] = [];
    stage.aloft = true;
    for (const row of rowsIn(fixtures)) {
      const [lng, lat] = row.middle;
      if (lng < west - px || lng > east + px || lat < south - py || lat > north + py) continue;
      const [dx, dy] = row.goes;
      let every = 1;
      if (row.apart) {
        const down = (row.apart * Math.abs(dx)) / stage.tall / ROOM[0],
          across = (row.apart * Math.abs(dy)) / stage.wide / ROOM[1];
        every = Math.ceil(
          (frame.event || stage.wide > HIGH ? 2 : 1) / Math.max(down, across, 0.02),
        );
        if (row.k % every && !isArch(row.k)) continue;
      }
      const [a, b] = [stage.spot([...row.from]), stage.spot([...row.to])];
      if (row.apart && isArch(row.k)) {
        arches.push([a, b]);
        continue;
      }
      let gust = 0;
      for (const { at, from } of this.gusts) {
        const age = time - from - metersFrom(at, row.middle) / GUST.fast;
        if (metersFrom(at, row.middle) > GUST.far || age < 0) continue;
        gust = Math.max(gust, ease(0, 0.25, age) * (1 - ease(GUST.lasts * 0.6, GUST.lasts, age)));
        if (age < GUST.falls) this.scraps(stage, a, b, age, row, wind.dir);
      }
      const rows = !feast || row.apart || 3 * stage.tall > THREE * 6 ? [0] : [-THREE, 0, THREE];
      for (const off of rows) {
        const [ox, oy] = [-dy * off, dx * off];
        hang(stage, [a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy], row.feast ? FEAST : feast ? FIESTA : CHRISTMAS[(row.k + row.seed) & 3]!, row.apart ? row.k / every : row.k + row.seed + off, frame, gust); // prettier-ignore
      }
    }
    for (const [a, b] of arches) arch(stage, a!, b!, time, night);
    stage.aloft = false;
  }

  /** The scraps of colored paper a gust shakes out of a row. */
  private scraps(
    stage: Stage,
    a: readonly [number, number],
    b: readonly [number, number],
    age: number,
    { k, seed, middle }: Row,
    [wx, wy]: readonly [number, number],
  ) {
    // prettier-ignore
    const many = stage.wide > 2.5 ? 1 : 3;
    const own = Math.round((middle[0] + middle[1]) * 1e6) + k + seed;
    for (let i = 0; i < many; i++) {
      const n = (own * 8 + i) & 0xffff;
      const life = GUST.falls * (0.5 + 0.5 * stage.dice(n, 61));
      if (age > life) continue;
      const share = stage.dice(n, 62);
      const drift = 1.5 * age + 1.2 * age * stage.dice(n, 63);
      const x = a[0] + (b[0] - a[0]) * share + wx * drift + 0.8 * Math.sin(age * 4 + n);
      const y = a[1] + (b[1] - a[1]) * share + wy * drift + 0.5 * Math.cos(age * 3 + n);
      const ink = [...FIESTA, 0xff74b8, 0x6fdc5a][n % 6]!;
      stage.mark(x, y, SCRAPS[(n + Math.floor(age * 5)) % (age > 0.6 * life ? 5 : 2)]!, mix(ink, 0xffffff, 0.2), On.lit); // prettier-ignore
    }
  }

  /** Whether a click is on a street that has flags over it: then the wind takes them. */
  tap({ at, agent, crowd, ground }: FestiveClick, frame: FestiveFrame) {
    const { fixtures, time } = frame;
    if (agent || crowd || isBare(frame) || ground === 'building') return false;
    const under = rowsIn(fixtures).some(({ from, to, middle }) => {
      if (metersFrom(middle, at) > 14) return false;
      const [x, y] = groundOf({ at: from, angle: 0 } as Parameters<typeof groundOf>[0], at),
        [dx, dy] = groundOf({ at: from, angle: 0 } as Parameters<typeof groundOf>[0], to);
      const share = clamp((x * dx + y * dy) / (dx * dx + dy * dy || 1));
      return Math.hypot(x - dx * share, y - dy * share) < THREE + 0.4;
    });
    if (!under) return false;
    this.gusts.push({ at, from: time, own: ++this.own });
    if (this.gusts.length > 4) this.gusts.shift();
    return true;
  }
  sounds({ time }: FestiveFrame): FestiveSound[] {
    return this.gusts.map(({ at: [lng, lat], from, own }) => ({ of: 'flags', id: own, age: time - from, lng, lat })); // prettier-ignore
  }
  /** Whoever is under them when the wind comes. */
  bubbles({ time, season }: FestiveFrame): FestiveBubble[] {
    return this.gusts
      .filter(({ from }) => time - from < STAYS)
      .map(({ at, own }) => ({
        ...{ id: `flags/${own}`, at },
        ...(season?.bunting?.corridors ? { topic: 'fiesta', turn: own } : { mood: 'festive' }),
      }));
  }
  /** Whether an arch of lamps is on the screen. */
  seen({ bounds: [west, south, east, north], fixtures, season }: FestiveFrame) {
    return !!season?.bunting && rowsIn(fixtures).some(({ apart, k, middle: [lng, lat] }) => apart > 0 && isArch(k) && lng >= west && lng <= east && lat >= south && lat <= north); // prettier-ignore
  }
  clear() {
    this.gusts = [];
  }
}

/** One row: a string from kerb to kerb with a flag at every other character of it. */
function hang(
  stage: Stage,
  a: readonly [number, number],
  b: readonly [number, number],
  inks: readonly Ink[],
  own: number,
  { time, wind, night, event }: FestiveFrame,
  gust: number,
) {
  const colors = (event && BACK.get(inks)) || inks;
  // The sun is on them, whatever cloud is over the street; by night the lamps outshine them.
  const on = night < 0.3 && !event ? On.lit : 0;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const steps = Math.max(1, Math.round(Math.max(Math.abs(dx) / stage.wide, Math.abs(dy) / stage.tall))); // prettier-ignore
  const level = Math.abs(dx) / stage.wide > Math.abs(dy) / stage.tall;
  // Up close each flag is a character, with the string between them; from afar a row is of one color.
  const each = steps >= 9 && level ? 2 : 1;
  const lean = leanOf(dx, dy);
  const [wx, wy] = wind.dir;
  const flat = Math.abs(wx) > Math.abs(wy) ? (wx > 0 ? '>' : '<') : wy > 0 ? 'V' : '^';
  const strong = clamp(0.55 + 0.6 * wind.strength + gust, 0, 1.4);
  const which = Math.abs(Math.round(own));
  const odd = which % each;
  const row = colors[which % colors.length]!;
  for (let i = 0; i <= steps; i++) {
    const x = a[0] + (dx * i) / steps,
      y = a[1] + (dy * i) / steps;
    if (each > 1 && i % each !== odd) {
      stage.mark(x, y, lean, STRING);
      continue;
    }
    // The wind goes along the street, and takes one flag after the other.
    const goes = time * (2.4 + 8 * gust) - (x * wx + y * wy) * 0.45 + i * 0.5;
    const blown = strong * (0.5 + 0.5 * Math.sin(goes));
    const ink = steps < 9 ? row : colors[(Math.floor(i / each) + which) % colors.length]!;
    stage.mark(x, y, blown < 0.45 ? 'v' : blown < 0.8 ? 'V' : flat, shaded(ink, blown, gust), on);
  }
}
/** Eight steps from a flag that hangs down to one that the wind holds up to the light. */
const SHADES = 8;
const shades = new Map<Ink, readonly Ink[]>();
function shaded(ink: Ink, blown: number, gust: number) {
  let all = shades.get(ink);
  if (!all) shades.set(ink, (all = Array.from({ length: SHADES }, (_, i) => mix(dimmed(ink, 0.1 * (1 - i / 3 > 0 ? 1 - i / 3 : 0)), 0xffffff, (0.6 * i) / SHADES)))); // prettier-ignore
  return all[Math.floor(clamp(0.45 * blown + 0.5 * gust, 0, 0.99) * SHADES)]!;
}

const LAMPS: readonly Ink[] = [0xffc43a, 0xff5a48, 0xfff0cf];
/** An arch over a street, as one sees it from above: two rows of lamps that run, and a star between. */
function arch(
  stage: Stage,
  a: readonly [number, number],
  b: readonly [number, number],
  time: number,
  night: number,
) {
  // prettier-ignore
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.hypot(dx, dy) || 1;
  const level = Math.abs(dx) / stage.wide > Math.abs(dy) / stage.tall;
  const steps = Math.max(2, Math.round(Math.max(Math.abs(dx) / stage.wide, Math.abs(dy) / stage.tall))); // prettier-ignore
  const on = night > 0.3 ? On.lit : 0;
  const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  if (night) {
    stage.glow(...middle, Math.max(9, long * 0.9, 4 * stage.wide), 0xffb050, 1.1 * night);
    for (const [x, y] of [a, b]) stage.glow(x, y, 6, 0xffc878, 0.4 * night);
  }
  const step = Math.floor(time * 2.5);
  const beams = stage.wide < 2.4 ? [-1, 1] : [0];
  for (const side of beams) {
    // A character apart, whatever that takes.
    const off = (side * (level ? stage.tall : 2 * stage.wide)) / 2;
    const [ox, oy] = [(-dy / long) * off, (dx / long) * off];
    for (let i = 0; i <= steps; i++) {
      const from = Math.abs(i - steps / 2) * 2;
      const runs = (((Math.round(from) - step + (side > 0 ? 1 : 0)) % 3) + 3) % 3;
      const ink = LAMPS[runs]!;
      stage.mark(a[0] + (dx * i) / steps + ox, a[1] + (dy * i) / steps + oy, '*', night > 0.3 ? mix(ink, 0xffffff, runs ? 0.1 : 0.45) : dimmed(ink, 0.25), on); // prettier-ignore
    }
  }
  for (const [x, y] of [a, b]) stage.mark(x, y, '#', 0xc9a24a, on);
  if (stage.wide > 1.3) return stage.mark(...middle, '@', 0xffe9a8, on);
  const [col, row] = [Math.floor(middle[0] / stage.wide), Math.floor(middle[1] / stage.tall)];
  ['\\|/', '-@-', '/|\\'].forEach((glyphs, down) =>
    [...glyphs].forEach((glyph, along) =>
      stage.set(col + along - 1, row + down - 1, glyph, glyph === '@' ? 0xffffff : 0xffe070, on),
    ),
  );
}
