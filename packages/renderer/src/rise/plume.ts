/**
 * One plume of smoke or dust, on a map that leans or a flat one, as a touch of the frame (touch/touches.ts): its heads
 * are worked out anew so many times a second, however many frames are drawn meanwhile. Such a touch is
 * `calm`: what all plumes show together is kept from flashing where they are drawn (calm.ts `Together`).
 */
import { mixed } from '../drawings/movers/looks';
import type { Meters } from '../life/sky';
import { clamp } from '../math';
import type { Pen } from '../touch/touches';
import { billow, type Billow, goldenAt, inkOf, LIGHT } from './billows';
import { type Climb, climbed, type Lean, seenFrom, spreadAt } from './lean';

/** One of its heads: where it is by the ground, m from the plume's place, and how it climbs, s. */
export type Head = Omit<Billow, 'lift'> & { climb: Climb; since: number; look: Look };
/** From dark to light, and its characters from dense to thin, a blank where nothing is seen of it; `lit` if a fire shines on it from below. */
export type Look = { tones: readonly [dark: number, light: number]; glyphs: string; lit?: boolean };

export type Air = {
  /** Life's clock, s, and the sun's height, degrees; the city's minutes past midnight. */
  clock: number;
  sun: number;
  minutes: number;
  lean: Lean;
  /** What of the ground is on the screen, m west, north, east and south of the plume's place. */
  view: readonly [west: number, north: number, east: number, south: number];
  /** How hard the fire under it burns, 0-1. */
  heat?: number;
};

const PLUME = {
  /** So many pictures of it are made in a second, and so finely is it worked out, m. */
  pictures: 12,
  fine: 0.8,
  thin: 0.16,
  /** So many characters out of the view it is still drawn. */
  past: 6,
  /** The light of a fire reaches so far up, m. */
  lit: 11,
  /** How much of its color the low sun takes over. */
  gold: 0.72,
} as const;
const SHADES = 10;
const GOLD = [0x8c4a22, 0xffc873] as const,
  GLOW = [0x7a3014, 0xffa552] as const,
  NIGHT = 0x0c1428;

type Mark = { col: number; row: number; glyph: string; color: number; glows: boolean };

export class Plume {
  private marks: readonly Mark[] = [];
  private key = '';

  draw({ wide, tall, night, mark }: Pen, heads: () => readonly Head[], air: Air) {
    // It reaches so far out of the view that a pan needs a new one only now and then.
    const past = PLUME.past * wide;
    const at = `${Math.round(air.view[0] / past)}/${Math.round(air.view[1] / past)}`;
    const key = `${Math.floor(air.clock * PLUME.pictures)}/${wide}/${air.lean.larger(10)}/${at}`;
    if (key !== this.key) this.marks = paint(heads(), wide, tall, night, air);
    this.key = key;
    for (const { glyph, col, row, color, glows } of this.marks) mark(glyph, col, row, color, glows);
  }
}

function paint(
  heads: readonly Head[],
  wide: number,
  tall: number,
  night: number,
  { sun, minutes, lean, view: [west, north, east, south], heat = 0 }: Air,
): Mark[] {
  const ups = heads.map(({ climb, since }) => climbed(climb, since));
  const billows = heads.map(({ x, y, n, age, dense, size, climb }, i): Billow => {
    const up = ups[i]!;
    return seenFrom(lean, { x, y, n, age, dense, lift: 0.3 * up, size: size * spreadAt(climb, up) }, up); // prettier-ignore
  });
  const gold = PLUME.gold * goldenAt(sun);
  // It stands in the east in the morning.
  const light = gold > 0 && minutes < 720 ? ([-LIGHT[0], LIGHT[1], LIGHT[2]] as const) : LIGHT;
  const known = new Map<number, number>();
  const colorOf = (i: number, shade: number, close: number) => {
    const share = shade / (SHADES - 1);
    const tone = ([dark, bright]: readonly [number, number]) => mixed(dark, bright, share);
    const plain = mixed(tone(heads[i]!.look.tones), tone(GOLD), gold);
    if (!close) return plain;
    return mixed(mixed(plain, NIGHT, 0.3 * night), tone(GLOW), 0.8 * heat * night * Math.sqrt(close)); // prettier-ignore
  };
  const marks: Mark[] = [];
  const [aside, beyond] = [PLUME.past * wide, PLUME.past * tall];
  const grain = {
    ...{ w: wide, h: tall, fine: PLUME.fine, thin: PLUME.thin, light },
    curls: wide < 0.6 * PLUME.fine ? 0.8 : 0,
    sees: (col: number, row: number) =>
      col * wide > west - aside && col * wide < east + aside && row * tall > north - beyond && row * tall < south + beyond, // prettier-ignore
  };
  billow(billows, grain, (col, row, _x, _y, dense, bright, i) => {
    const { look } = heads[i]!;
    const shade = Math.round(bright * (SHADES - 1));
    const close = look.lit && night > 0 ? Math.ceil(8 * clamp(1 - ups[i]! / PLUME.lit)) / 8 : 0;
    const key = i * SHADES + shade;
    const glyph = inkOf(look.glyphs, dense, bright, PLUME.thin);
    if (glyph === ' ') return;
    let color = known.get(key);
    if (color === undefined) known.set(key, (color = colorOf(i, shade, close)));
    marks.push({ glyph, col, row, color, glows: close > 0 || gold > 0 }); // prettier-ignore
  });
  return marks;
}

/** The part of the ground on the screen, m from a place. */
export const viewFrom = (
  [left, top]: Meters,
  [right, bottom]: Meters,
  [x, y]: Meters,
): Air['view'] => [left - x, top - y, right - x, bottom - y];
