/**
 * Where the scenes of the timeline play (scenes.ts): the characters of the screen, for acts to put
 * their own on. A place is in meters from the top left character, x to the right and y down, so an
 * act says how large things are and not how many characters that takes. Whatever is drawn stands on
 * whole characters of the ground, like everything else on the map. Nothing here touches the GPU,
 * so a scene can be tested, and looked at, without one.
 */
import type { HistoryPosition } from '@atlas/shared';
import type { FestiveStand } from '../festive/stand';
import { SIZES } from '../characters';
import { artStamp, Role, type Art, type Stamp } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { LETTERS } from '../shaders/ascii';
import { raisedOf, seenAt, type Tilt } from '../tilt';
import { clamp } from '../math';
import type { Walkers } from './walkers';

export { clamp };

/** A color as 0xRRGGBB. */
export type Ink = number;

/**
 * Where a character shows, a bit each; the first three are the ground it goes on, all if none. One
 * looks down on it all, so whatever isn't `over` the crowns of trees is under them.
 */
export const On = {
  roofs: 1,
  land: 2,
  water: 4,
  /** On all of them, a building that leans among them: for what hangs on its roof. */
  any: 7,
  over: 8,
  /** It gives its own light, so night doesn't dim it. */
  lit: 16,
  /** It stands up on a map that leans (festive/stand/relief.ts): its ground is that under its heart. */
  stands: 32,
  /** Light on the ground: whoever stands up there hides it, though it is `over` the crowns. */
  floor: 64,
} as const;

/** Each character's number in the atlas plus one, by its code. */
export const NUMBERS = new Uint8Array(128);
LETTERS.forEach((glyph, i) => (NUMBERS[glyph.charCodeAt(0)] = i + 1));

/** What a stamp's characters are colored by their role (drawings/stamps.ts `Role`). */
export type Paints = {
  paint: Ink;
  /** Its second color, and its third: legs or stripes, and hair or a hat. */
  accent?: Ink;
  crown?: Ink;
};

/** A color `share` of the way from one to another. */
export const mix = (a: Ink, b: Ink, share: number): Ink =>
  // It is asked for thousands of times a picture, hence so plain.
  (part(a >> 16, b >> 16, share) << 16) |
  (part((a >> 8) & 255, (b >> 8) & 255, share) << 8) |
  part(a & 255, b & 255, share);
const part = (from: number, to: number, share: number) => Math.round(from + (to - from) * share);
/** A color `share` of the way to black. */
export const dimmed = (color: Ink, share: number) => mix(color, 0, share);

/** 0 before `from`, 1 after `to`, and eased between them. */
export const ease = (from: number, to: number, at: number) => {
  const share = clamp((at - from) / (to - from || 1e-6));
  return share * share * (3 - 2 * share);
};

/** Which of their sizes whoever moves has at the scale of a stage: 0 the closest, 4 a mark. */
export const scaleOf = ({ wide }: Pick<Stage, 'wide'>) =>
  SIZES.filter((from) => wide >= from).length;

/** The lines that lean the way (`dx`, `dy`) runs on the screen, in meters. */
export const leanOf = (dx: number, dy: number) => {
  const long = Math.hypot(dx, dy) || 1;
  if (Math.abs(dy) < 0.38 * long) return '-';
  if (Math.abs(dx) < 0.3 * long) return '|';
  return dx * dy < 0 ? '/' : '\\';
};

/** What a stamp's characters look like by their role, `at` 0-1 anew for what never holds still. */
function inkOf(role: number, { paint, accent = 0xe9dcb8, crown = 0x9a7a62 }: Paints, at: number) {
  switch (role) {
    case Role.roof:
      return dimmed(paint, 0.14);
    case Role.glass:
      return 0x73c2f2;
    case Role.trim:
      return mix(paint, 0x80858f, 0.7);
    case Role.accent:
      return accent;
    case Role.wheel:
      return 0x808594;
    case Role.skin:
      return 0xe69e70;
    case Role.faint:
    case Role.shade:
      return dimmed(paint, 0.38);
    case Role.pale:
      return 0xe6ede6;
    case Role.beak:
      return 0xffbd40;
    case Role.crown:
      return crown;
    case Role.lit:
      return mix(paint, 0xffffff, 0.22);
    case Role.under:
      return dimmed(accent, 0.3);
    case Role.cloth:
      return dimmed(crown, 0.12);
    case Role.foam:
      return mix(0x9ed1eb, 0xf2f2f2, at);
    case Role.steam:
      return mix(0x737373, 0xd9d9d9, at);
    case Role.flame:
      return mix(0xff8c26, 0xffe073, at);
    case Role.spin:
      return 0x9ea6b3;
    case Role.head:
    case Role.head + 1:
      return 0xfff2bd;
    case Role.tail:
    case Role.tail + 1:
      return 0xf23d2e;
    default:
      return paint;
  }
}
/** How large a lamp or a small fire is, m. */
const LAMP_SIZE = 0.3;
/** What burns or shines by itself. */
const LIT: ReadonlySet<number> = new Set([Role.flame, Role.beak]);

/** A line on the ground, for whoever follows it. */
export type Route = {
  /** How long it is, m. */
  length: number;
  /** Where one is after `gone` m, and the way ahead there, radians clockwise from facing right. */
  after(gone: number): { x: number; y: number; angle: number };
};

export type StageView = {
  cols: number;
  rows: number;
  /** What a character covers, m. */
  wide: number;
  tall: number;
  /** Which character on the ground the first one is: scatter keeps its place while the map pans. */
  base: readonly [number, number];
  /** Where a place is, in characters from the top left. */
  project: (lng: number, lat: number) => readonly [number, number];
  /** The other way round, for places on the screen. */
  lngLat?: (col: number, row: number) => [lng: number, lat: number];
  /** How buildings lean (tilt.ts), its middle in m from the top left. */
  tilt?: Tilt | undefined;
};

/** A light on a stage that somebody has a shadow of: where, how high up, how far it shines and how large it is, m, and how brightly, 0-1. */
export type StageLamp = {
  x: number;
  y: number;
  high: number;
  reach: number;
  strength: number;
  size: number;
};

/** Of `Stage.hearts`: right here. */
export const MIDDLE = 128;

export class Stage {
  cols = 0;
  rows = 0;
  wide = 1;
  tall = 1;
  /** Seconds since the scene began; an act is told the time since its own start. */
  time = 0;
  /** Visitors who want no motion get one picture: nothing that depends on a frame before it. */
  still = false;
  /** How dark the scene is, 0-1. */
  night = 0;
  /** Color, and a character's number plus one, or 0 for none; and where it shows (`On`). */
  marks = new Uint8Array(0);
  rules = new Uint8Array(0);
  /** How many columns and rows on whoever it is part of has their middle, from 128 (`whole`). */
  hearts = new Uint8Array(0);
  /** Light that falls on what is there, and how much of its own color that keeps. */
  light = new Uint8ClampedArray(0);
  /** Which of it comes from one place, so that whoever stands in it has a shadow by night. */
  lamps: StageLamp[] = [];
  /** What acts are on now draws in the air, over the crowns of trees. */
  aloft = false;
  /** What stands up on it, while the map leans and is near enough (festive.ts). */
  stand: FestiveStand | undefined;
  /** Who walks on it, for the map to draw between its characters, once it can. */
  walkers: Walkers | undefined;
  private heart: readonly [col: number, row: number] | undefined;
  private view: StageView | undefined;
  private readonly stamps = new Map<string, Stamp>();

  /** Clears the stage for another picture. */
  open(view: StageView, time: number, night = 0, still = false) {
    const { cols, rows, wide, tall } = view;
    Object.assign(this, { cols, rows, wide, tall, view, time, night, still });
    const size = cols * rows;
    if (this.rules.length !== size) {
      this.marks = new Uint8Array(size * 4);
      this.rules = new Uint8Array(size);
      this.hearts = new Uint8Array(size * 2);
      this.light = new Uint8ClampedArray(size * 4);
    }
    this.marks.fill(0);
    this.rules.fill(0);
    this.hearts.fill(MIDDLE);
    this.light.fill(0);
    this.lamps = [];
    for (let i = 3; i < size * 4; i += 4) this.light[i] = 255 * (1 - 0.6 * night);
    this.walkers?.open(view, time);
  }

  /** How large the stage is, m. */
  get width() {
    return this.cols * this.wide;
  }
  get height() {
    return this.rows * this.tall;
  }

  /** Where a place is on the stage, m. */
  spot([lng, lat]: HistoryPosition): [number, number] {
    const [col, row] = this.view!.project(lng, lat);
    return [col * this.wide, row * this.tall];
  }

  /** Where the roof of a building so many m high is seen, of what stands at a place on the stage. */
  roofAt(x: number, y: number, height = 0): readonly [number, number] {
    return seenAt(this.view!.tilt, [x, y], raisedOf(height));
  }

  /** A path to follow; `aside` m to the right of it, for those who go beside each other. */
  route(path: readonly HistoryPosition[]): Route {
    const points = path.map((at) => this.spot(at));
    const ends = [0];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!];
      ends.push(ends[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    return {
      length: ends.at(-1)!,
      after: (gone) => {
        let i = 1;
        while (i < points.length - 1 && gone > ends[i]!) i++;
        const [a, b] = [points[i - 1]!, points[i]!];
        const long = ends[i]! - ends[i - 1]! || 1;
        // Before the start and past the end it goes straight on.
        const share = (gone - ends[i - 1]!) / long;
        return {
          x: a[0] + (b[0] - a[0]) * share,
          y: a[1] + (b[1] - a[1]) * share,
          angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
        };
      },
    };
  }

  /** 0-1, always the same for a character of the ground and a `tag`. */
  grain(col: number, row: number, tag = 0) {
    const [left, top] = this.view!.base;
    return sample((left + col) & 0xffff, (top + row) & 0xffff, tag);
  }
  /** 0-1, always the same for the `n`th of something and a `tag`. */
  dice(n: number, tag = 0) {
    return sample(n, tag, 41);
  }
  /** Which turn of something it is that goes `rate` times a second; 0 in a still picture. */
  beat(rate: number, own = 0) {
    return Math.floor(this.time * rate + own * 97);
  }

  /** Whether any of what reaches `reach` m from a place is on the screen. */
  sees(x: number, y: number, reach = 0) {
    return x > -reach && y > -reach && x < this.width + reach && y < this.height + reach;
  }

  /** Puts a character in a column and a row. */
  set(col: number, row: number, glyph: string, color: Ink, on = 0) {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return;
    const i = row * this.cols + col;
    this.marks[i * 4] = color >> 16;
    this.marks[i * 4 + 1] = (color >> 8) & 255;
    this.marks[i * 4 + 2] = color & 255;
    this.marks[i * 4 + 3] = NUMBERS[glyph.charCodeAt(0)]!;
    this.rules[i] = this.aloft ? on | On.over : on;
    this.hearts[i * 2] = MIDDLE + (this.heart ? this.heart[0] - col : 0);
    this.hearts[i * 2 + 1] = MIDDLE + (this.heart ? this.heart[1] - row : 0);
  }
  /**
   * Draws somebody whose middle is at a place: nobody is half there, so when a tree is over that
   * none of them shows.
   */
  whole(x: number, y: number, draw: () => void) {
    this.heart = [Math.floor(x / this.wide), Math.floor(y / this.tall)];
    draw();
    this.heart = undefined;
  }
  /** Puts one where a place is. */
  mark(x: number, y: number, glyph: string, color: Ink, on = 0) {
    this.set(Math.floor(x / this.wide), Math.floor(y / this.tall), glyph, color, on);
  }
  /** Whether the scene has a character there already. */
  taken(col: number, row: number) {
    return this.marks[(row * this.cols + col) * 4 + 3]! > 0;
  }
  /** Whether the scene has something in the air there already. */
  isAloft(col: number, row: number) {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return false;
    return this.taken(col, row) && (this.rules[row * this.cols + col]! & On.over) > 0;
  }
  /** Whether it is on the stage, and the scene has nothing there. */
  isFree(col: number, row: number) {
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows && !this.taken(col, row);
  }
  /** Takes away what the scene has put there, so the map shows again. */
  wipe(col: number, row: number) {
    if (col >= 0 && row >= 0 && col < this.cols && row < this.rows)
      this.marks[(row * this.cols + col) * 4 + 3] = 0;
  }
  /** Leaves the ground blank there, so what stands on it stands apart. */
  clear(col: number, row: number, on = 0) {
    this.set(col, row, ' ', 0, on);
  }

  /** A line of characters, each leaning the way the line runs, or all of them `glyph`. */
  line(
    from: readonly [number, number],
    to: readonly [number, number],
    color: Ink,
    { glyph, on = 0 }: { glyph?: string; on?: number } = {},
  ) {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const steps = Math.max(1, Math.round(Math.max(Math.abs(dx) / this.wide, Math.abs(dy) / this.tall))); // prettier-ignore
    const drawn = glyph ?? leanOf(dx, dy);
    for (let i = 0; i <= steps; i++)
      this.mark(from[0] + (dx * i) / steps, from[1] + (dy * i) / steps, drawn, color, on);
  }

  /**
   * Light of a color on everything within `reach` m, the most in the middle. `high`: how high up its lamp
   * or flame is, m, if it has one; many bulbs in a row or a crowd's candles throw no shadow.
   */
  glow(x: number, y: number, reach: number, color: Ink, strength = 1, high = 0) {
    if (high && this.sees(x, y, reach))
      this.lamps.push({ x, y, high, reach, strength, size: LAMP_SIZE });
    const { wide, tall, cols, rows, light } = this;
    const [r, g, b] = [(color >> 16) * strength, ((color >> 8) & 255) * strength, (color & 255) * strength]; // prettier-ignore
    const [left, right] = [Math.floor((x - reach) / wide), Math.ceil((x + reach) / wide)];
    const [top, bottom] = [Math.floor((y - reach) / tall), Math.ceil((y + reach) / tall)];
    const [from, to] = [Math.max(0, left), Math.min(cols, right)];
    for (let row = Math.max(0, top); row < Math.min(rows, bottom); row++) {
      const dy = (row + 0.5) * tall - y;
      for (let col = from, i = (row * cols + from) * 4; col < to; col++, i += 4) {
        const dx = (col + 0.5) * wide - x;
        // Not `hypot`, which takes ten times as long.
        const near = 1 - Math.sqrt(dx * dx + dy * dy) / reach;
        if (near <= 0) continue;
        const share = near * near;
        light[i] = light[i]! + r * share;
        light[i + 1] = light[i + 1]! + g * share;
        light[i + 2] = light[i + 2]! + b * share;
        // What is lit is seen again as by day.
        light[i + 3] = light[i + 3]! + (255 - light[i + 3]!) * share * 0.8;
      }
    }
  }

  /** Stamps are drawn once for each `key`, which has to say all they depend on. */
  stampOf(key: string, draw: () => Stamp): Stamp {
    let stamp = this.stamps.get(key);
    if (!stamp) {
      if (this.stamps.size > 4000) this.stamps.clear();
      this.stamps.set(key, (stamp = draw()));
    }
    return stamp;
  }
  /**
   * Puts a stamp with its middle at a place; `bare`, without the margin that keeps it apart; or its
   * margin `spares` what the scene has there already.
   */
  stamp(
    stamp: Stamp,
    x: number,
    y: number,
    paints: Paints,
    /** `blank`: only its room, for whoever goes there between the characters (walkers.ts). */
    { on = 0, bare = false, spares = false, blank = false } = {},
  ) {
    const left = Math.round(x / this.wide - stamp.cols / 2),
      top = Math.round(y / this.tall - stamp.rows / 2);
    for (let row = 0; row < stamp.rows; row++)
      for (let col = 0; col < stamp.cols; col++) {
        const from = (row * stamp.cols + col) * 2;
        const role = stamp.cells[from + 1]!;
        if (role === Role.none || (bare && role === Role.clear)) continue;
        if (role === Role.clear || blank) {
          if (!spares || this.isFree(left + col, top + row)) this.clear(left + col, top + row, on);
          continue;
        }
        const at = this.dice(row * 64 + col, this.beat(6));
        const glyph = String.fromCharCode(stamp.cells[from]!);
        const ink = inkOf(role, paints, at);
        this.set(left + col, top + row, glyph, ink, LIT.has(role) ? on | On.lit : on);
      }
  }
  /** A drawing by hand (drawings/stamps.ts `Art`), turned as `artStamp` turns it. */
  art(
    key: string,
    drawing: Art,
    x: number,
    y: number,
    paints: Paints,
    { turn = 0, on = 0, bare = false, blank = false } = {},
  ) {
    const stamp = this.stampOf(`${key}/${turn}`, () => artStamp(drawing, turn));
    this.stamp(stamp, x, y, paints, { on, bare, blank });
  }

  /**
   * Something as large as it really is, from its plan: rows of characters as seen when it heads to
   * the right, each colored by `inks` by the letter in the same place of `parts`. It turns the way
   * it heads; lines in it lean along with it.
   */
  plan(
    { glyphs, parts, inks }: Plan,
    x: number,
    y: number,
    [length, width]: readonly [number, number],
    angle: number,
    on = 0,
  ) {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const reach = Math.hypot(length, width) / 2;
    if (!this.sees(x, y, reach)) return;
    const { wide, tall } = this;
    const [left, right] = [Math.floor((x - reach) / wide), Math.ceil((x + reach) / wide)];
    const [top, bottom] = [Math.floor((y - reach) / tall), Math.ceil((y + reach) / tall)];
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++) {
        const dx = (col + 0.5) * wide - x,
          dy = (row + 0.5) * tall - y;
        const u = (dx * cos + dy * sin) / length + 0.5,
          v = (dy * cos - dx * sin) / width + 0.5;
        if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
        const line = Math.floor(v * glyphs.length);
        const at = Math.floor(u * glyphs[line]!.length);
        const part = parts[line]![at] ?? ' ';
        if (part === ' ') continue;
        const glyph = glyphs[line]![at]!;
        this.set(col, row, turned(glyph, angle), inks[part]!, on);
      }
  }

  /** Which character of the ground is at the top left: a pattern counted from it stays put too. */
  get corner() {
    return this.view!.base;
  }
}

export type Plan = {
  glyphs: readonly string[];
  parts: readonly string[];
  inks: Readonly<Record<string, Ink>>;
};

/** Lines, by eighths of a turn from lying flat. */
const TURNS = ['-', '\\', '|', '/'];
function turned(glyph: string, angle: number) {
  const at = TURNS.indexOf(glyph);
  if (at < 0) return glyph;
  return TURNS[(at + Math.round((angle * 4) / Math.PI) + 8) % 4]!;
}
