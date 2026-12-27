/**
 * The boat that fetches people out of a flooded street (life/rescue-boat.ts), in characters, seen
 * from straight above: an orange hull with a white bow, its planks darker. One with a hard hat and a
 * pole is at either end, and between them whoever they have fetched, some under umbrellas. Where the
 * characters are large it is larger than life, or nobody would see who is in it.
 */
import { cellHash } from '../glyphs/select';
import type { RescueLook } from '../life/rescue-boat';
import { VEHICLES } from '../life/vehicles';
import { stringMarks, type Mark } from './kites';
import { framed, Role, type Stamp } from './stamps';

export const RESCUE_COLORS = {
  hull: 0xff6a1a,
  white: 0xfff4e4,
  hat: 0xffe23e,
  vest: 0xff7a1e,
  face: 0xe69e70,
  pole: 0xe0c48c,
  lamp: 0xfff0b8,
  /** What blinks, while it is lit and while it is not. */
  blink: [0xff3020, 0x7c1c14],
} as const;

const LOOK = {
  /** How many characters it is across at least: in rows where it lies level, and in columns upright. */
  across: [3, 5],
  /** How many characters one who rows takes along a level boat, an umbrella, and those without one. */
  seats: [1, 3, 2],
  /** How much closer they sit where it lies on a slant. */
  slant: 0.05,
  /** What it has before the first of them and behind the last, characters. */
  ends: [2.4, 1.1],
  /** Its bow is white from here on, 0 (its middle) to 1, and its sides close in on the tip there, rad. */
  bow: 0.52,
  closes: 0.6,
  /** For how much of a push the pole is in the water. */
  pull: 0.62,
  /** How far a pole reaches out from the side, m and at least so many characters, how much of that they
   * draw in for the next push, and how far it goes back and forth, m. */
  pole: { reach: 1.1, least: 1.6, draws: 0.4, swing: 1.1 },
  /** How often a second its light blinks, for how much of that, and how often they wave. */
  blinks: 1.4,
  lit: 0.45,
  waves: 3,
  /** Up to which of the drawings' sizes (characters.ts `SIZES`) there is room for all of this, and for
   * who is in it. */
  whole: 2,
  hint: 3,
} as const;

type Cell = readonly [wide: number, tall: number];
/** How much of a line that heads so is in one character, m. */
const charAlong = (cos: number, sin: number, [wide, tall]: Cell) =>
  Math.min(wide / Math.abs(cos), tall / Math.abs(sin));
/** How large it is drawn, m, and where they sit, m ahead of its middle, from the bow to the stern. */
export type Hull = { length: number; width: number; seats: readonly number[] };
export function hullOf(angle: number, cell: Cell): Hull {
  const [wide, tall] = cell;
  const { length, width } = VEHICLES.rescueboat;
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const [level, upright] = LOOK.across;
  const [rower, canopy, bare] = LOOK.seats;
  const wides = [rower, canopy, bare, canopy, rower];
  const char = charAlong(cos, sin, cell);
  // On a slant they are out of each other's way both across and down, so they sit closer.
  const close = 1 - LOOK.slant * 2 * cos * sin;
  const places = [0];
  for (let i = 1; i < wides.length; i++) {
    const cols = (wides[i - 1]! + wides[i]!) / 2;
    places.push(places.at(-1)! + close * Math.min((cols * wide) / cos, tall / sin));
  }
  const inside = places.at(-1)!;
  const [bow, stern] = LOOK.ends;
  const least = inside + (bow + stern) * char;
  // With room to spare they sit further apart.
  const more = Math.max(1, (length - (bow + stern) * char) / inside);
  const whole = Math.max(length, least);
  const first = whole / 2 - bow * char;
  return {
    length: whole,
    width: Math.max(width, Math.hypot(cos * level * tall, sin * upright * wide)),
    seats: places.map((at) => first - at * more),
  };
}
/** How far its sides are from its middle line, as a share of half its width, -1 (stern) to 1 (bow) along it. */
const beamAt = (u: number) =>
  Math.abs(u) > 1
    ? -1
    : u > 0.2
      ? 1 - ((u - 0.2) / 0.8) ** 1.8
      : u < -0.7
        ? 1 - 0.5 * ((-0.7 - u) / 0.3) ** 2
        : 1;

/** Its tip, by the way it points on the screen. */
const TIPS = '>v<^';
const tipOf = (angle: number) => TIPS[(Math.round((angle * 2) / Math.PI) + 8) % 4]!;

/** Whether one of its characters is there yet, while so much of it is `shown`, 0-1. */
export const isThere = (col: number, row: number, shown: number) =>
  (cellHash(col, row) & 255) < shown * 256;

/** The hull, empty: it lies `angle` radians clockwise from facing right. */
export function hullStamp(angle: number, cell: Cell, shown = 1): Stamp {
  const [wide, tall] = cell;
  const { length, width } = hullOf(angle, cell);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const half = (size: number, room: number) => Math.ceil((size / room - 1) / 2);
  const [c, r] = [
    half(Math.abs(cos) * length + Math.abs(sin) * width, wide),
    half(Math.abs(sin) * length + Math.abs(cos) * width, tall),
  ];
  // Along it from -1 to 1, and how far within its side a character is, in halves of its width.
  const at = (col: number, row: number) => {
    const [x, y] = [(col - c) * wide, (row - r) * tall];
    const u = (2 * (x * cos + y * sin)) / length,
      v = (2 * (y * cos - x * sin)) / width;
    return { u, v, within: beamAt(u) - Math.abs(v) };
  };
  const covers = (col: number, row: number) => at(col, row).within >= 0;
  const beside = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const;
  // The character furthest ahead is its tip.
  let tip = { col: 0, row: 0, far: -1 };
  for (let row = 0; row <= 2 * r; row++)
    for (let col = 0; col <= 2 * c; col++) {
      const { u, v, within } = at(col, row);
      const far = u - Math.abs(v) / 9;
      if (within >= 0 && far > tip.far) tip = { col, row, far };
    }
  const isTip = (col: number, row: number) => col === tip.col && row === tip.row;
  // One that hangs on by a single side is a splinter.
  const has = (col: number, row: number) =>
    covers(col, row) &&
    (isTip(col, row) || beside.filter(([dx, dy]) => covers(col + dx, row + dy)).length > 1);
  return framed(2 * c + 1, 2 * r + 1, (col, row) => {
    if (!has(col, row) || !isThere(col, row, shown)) return undefined;
    if (isTip(col, row)) return [Role.accent, tipOf(angle)];
    // Solid all through, or it is only some strokes on the water.
    if (beside.every(([dx, dy]) => has(col + dx, row + dy))) return [Role.shade, '='];
    const { u, v } = at(col, row);
    if (u <= LOOK.bow) return [Role.paint, '#'];
    if (Math.abs(v) < 0.1) return [Role.accent, '#'];
    // Its sides close in on the tip.
    const side = angle - Math.sign(v) * LOOK.closes;
    const lean = Math.round(
      (Math.atan2(Math.sin(side) / tall, Math.cos(side) / wide) * 4) / Math.PI,
    );
    return [Role.accent, lean & 1 ? '/\\'[((lean + 5) >> 1) & 1]! : '#'];
  });
}

export type Lit = Mark & { color: number; glows?: true };
type Aboard = {
  angle: number;
  cell: Cell;
  time: number;
  /** What is its own, 0-1. */
  own: number;
  dark: boolean;
  /** What to draw a shirt or an umbrella in. */
  paintOf: (paint: number) => number;
};
const LAMP = { color: RESCUE_COLORS.lamp, glows: true } as const;
/** The light at its stern, on and off. */
const blinking = (time: number, own: number): Pick<Lit, 'color' | 'glows'> => {
  const on = (time * LOOK.blinks + own) % 1 < LOOK.lit;
  return { color: RESCUE_COLORS.blink[+!on]!, ...(on && { glows: on }) };
};
/** Everything that is in the hull and over it, in characters from its middle, the lowest first. */
export function aboardMarks(
  { seats, rains, waves, stroke }: RescueLook,
  { angle, cell, time, own, dark, paintOf }: Aboard,
): Lit[] {
  const { length, width, seats: places } = hullOf(angle, cell);
  const [wide, tall] = cell;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const { hat, vest, pole, face } = RESCUE_COLORS;
  const spot = (ahead: number, right: number) =>
    [(ahead * cos - right * sin) / wide, (ahead * sin + right * cos) / tall] as const;
  const marks: Lit[] = [];
  const put = (text: string, [x, y]: readonly [number, number], color: number, ends = color) => {
    const left = Math.round(x) - (text.length - 1) / 2;
    [...text].forEach((glyph, i) => {
      if (glyph !== ' ')
        marks.push({ glyph, col: left + i, row: Math.round(y), color: glyph === '(' || glyph === ')' ? ends : color }); // prettier-ignore
    });
  };
  // Side by side where they sit across the screen.
  const up = Math.abs(sin) > 0.62;
  const canopies = seats.filter(({ canopy }) => canopy !== undefined),
    others = seats.filter(({ canopy }) => canopy === undefined);
  const beat = Math.floor(time * LOOK.waves + 9 * own);
  // Along the screen one has a shoulder above and below the head, and across it beside that.
  const shoulders = ([x, y]: readonly [number, number], color: number) => {
    if (up) return put('8 8', [x, y], color);
    put('8', [x, y - 1], color);
    put('8', [x, y + 1], color);
  };
  /** Both arms up, over whatever is there. */
  const raised = ([x, y]: readonly [number, number], color: number) =>
    put('\\ /', [x, y - 1], color);
  others.slice(0, 2).forEach(({ shirt }, i, both) => {
    const [x, y] = spot(places[2]!, 0);
    // Side by side, or one right behind the other.
    const col = both.length < 2 ? Math.round(x) : up ? Math.round(x) + 2 * i - 1 : Math.round(x - 0.5) + i; // prettier-ignore
    // Two beside each other share the shoulder between them.
    shoulders([col, y], paintOf(shirt));
    if (waves && (beat + i) % 2) put(i ? '/' : '\\', [col + (i ? 1 : -1), y - 1], paintOf(shirt));
    put('o', [col, y], face);
  });
  canopies.slice(0, 2).forEach(({ shirt, canopy }, i) => {
    const at = spot(places[i ? 3 : 1]!, 0);
    if (rains) put((beat >> 3) % 2 ? '{*}' : '{+}', at, paintOf(canopy!));
    else {
      put('(o)', at, face, paintOf(shirt));
      if (waves && (beat + i) % 2) raised(at, paintOf(shirt));
    }
  });
  // One poles on the left at the bow, the other on the right at the stern, by turns.
  [0, 1].forEach((i) => {
    const place = places[i ? 4 : 0]!,
      side = i ? 1 : -1;
    const turn = (stroke + i / 2) % 1,
      { pull } = LOOK;
    const pushed = Math.min(1, turn / pull),
      drawn = Math.max(0, (turn - pull) / (1 - pull));
    const swing = LOOK.pole.swing * (1 - 2 * (pushed - drawn));
    const char = charAlong(sin, cos, cell);
    const reach =
      Math.max(LOOK.pole.reach, LOOK.pole.least * char) *
      (1 - LOOK.pole.draws * Math.sin(Math.PI * drawn));
    const line = [
      spot(place + 0.2 * swing, side * (width / 2 + 0.1 * char)),
      spot(place + swing, side * (width / 2 + reach)),
    ].map(([x, y]) => [x + 0.5, y + 0.5] as const);
    for (const mark of stringMarks(line)) marks.push({ ...mark, color: pole });
    const arms = waves && (beat + i) % 2;
    const at = spot(place, 0);
    shoulders(at, vest);
    put('@', at, hat);
    if (arms) raised(at, vest);
  });
  const char = charAlong(cos, sin, cell);
  // Right behind the one at the stern, never over them.
  const [bow, stern] = [spot(length / 2 + 0.5 * char, 0), spot(places[4]! - char, 0)];
  const light = ([x, y]: readonly [number, number], look: Pick<Lit, 'color' | 'glows'>) =>
    marks.push({ glyph: '*', col: Math.round(x), row: Math.round(y), ...look });
  light(stern, blinking(time, own));
  if (dark) light(bow, LAMP);
  return marks;
}

/**
 * From further off it is an orange boat a few characters long, with a white tip and who is in it; in
 * the dark its lamps are its ends.
 */
export function smallMarks(
  { seats, rains }: RescueLook,
  { angle, cell, size, time, own, dark, paintOf }: Aboard & { size: number },
): Lit[] {
  type One = Omit<Lit, 'col' | 'row'>;
  const [wide, tall] = cell;
  const { hull, white, hat } = RESCUE_COLORS;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const char = charAlong(cos, sin, cell);
  const far = size > LOOK.hint;
  // Up or down the screen it has a side on either side of them, and else only its ends.
  const sides = !far && Math.abs(sin) > 0.5;
  const plank: One = { glyph: '#', color: hull };
  const inside = [0, 1].map((i): One => {
    const one = seats[i];
    if (!one) return i ? { glyph: '=', color: hull } : { glyph: '@', color: hat };
    return rains && one.canopy !== undefined
      ? { glyph: '*', color: paintOf(one.canopy) }
      : { glyph: 'o', color: paintOf(one.shirt) };
  });
  const row: One[] = [
    dark ? { glyph: '*', ...LAMP } : { glyph: tipOf(angle), color: white },
    ...(far ? [] : sides ? inside : [plank, ...inside]),
    dark && !far ? { glyph: '*', ...blinking(time, own) } : plank,
  ];
  return row.flatMap((one, i) => {
    const ahead = ((row.length - 1) / 2 - i) * char;
    const place = { col: Math.round((ahead * cos) / wide), row: Math.round((ahead * sin) / tall) };
    if (!sides || !i) return [{ ...place, ...one }];
    return [-1, 0, 1].map((by) => ({ ...place, ...(by ? plank : one), col: place.col + by }));
  });
}
export const isSmall = (size: number) => size > LOOK.whole;
