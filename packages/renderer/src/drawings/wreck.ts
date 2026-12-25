/**
 * A road accident in characters, from straight above (life/crash.ts): what a bump did to a vehicle, the
 * sparks as they touch, what lies on the street, the tow truck's bed off its frame with its cable, and
 * what the police wear. Drawn by drawings/agents.ts, among all the others who move.
 */
import { sample, type Wind } from '../life/exhaust';
import { SIZES } from '../characters';
import { TOW_BED, type Wreck } from '../life/crash-look';
import type { WorksThing } from '../life/street-works';
import { mixed } from './branch';
import { stringMarks, type Mark } from './kites';
import { figuresOf, framed, Role, type Made, type Stamp } from './stamps';

type Point = readonly [number, number];
export type Colored = Mark & { color: number };

/** Both sides of what is the same on its left and right, from the edge in. */
const both = (...half: readonly string[]) => [...half, ...[...half].reverse()];
/** The tow truck without its bed: a ladder of two rails between its wheels, as far as the cab. */
export const TOW_FRAME: Made = {
  length: 7.5,
  width: 2.4,
  fine: [
    both(
      '....WWW.............BWWWBmBB',
      'IIIIIIIIIIIIIIIIIIIIsLLRVVBB',
      'EErEEEErEEEErEEEErEEsLLRVVBB',
    ),
  ],
  plan: ['TIIIIIIIIIIBLLGH', 'IIIIIIIIIIIBLLRB', 'TIIIIIIIIIIBLLGH'],
};
/** And the bed by itself. */
export const BED: Made = {
  length: TOW_BED.end - TOW_BED.front,
  width: 2.4,
  fine: [both('IIIIIIIIIIIIIIIIIIII', 'nEEEErEEEEErEEEEErEE', 'nEEEErEEEEErEEEEErNN')],
  plan: ['EEEEEEEEEEE', 'DEEEEEEEEEN', 'EEEEEEEEEEE'],
  square: true,
};
/** How far behind the middle of the truck the middle of its bed is, and its winch, m, and how high the bed is there. */
export const bedAt = (bed: number) => (TOW_BED.front + TOW_BED.end) / 2 + TOW_BED.slides * bed;
export const winchAt = (bed: number) => TOW_BED.front + 0.35 + TOW_BED.slides * bed;
const BED_HIGH = 1.1;
export function highAt(back: number, bed: number): number {
  const along = (back - TOW_BED.front - TOW_BED.slides * bed) / (TOW_BED.end - TOW_BED.front);
  return along > 1 ? 0 : BED_HIGH * (1 - bed * Math.max(0, along));
}

/** How far ahead of the middle of the truck the lamps across its cab are, m. */
const BAR_AT = 2;
/**
 * One half of those lamps flashes in amber, and the other waits for its turn. Where the truck is only a
 * few characters none may be the lamps' own: then the nearest one goes on and off.
 */
export function flashing(stamp: Stamp, half: 0 | 1, angle: number, [wide, tall]: Point): Stamp {
  const { cols, rows } = stamp;
  const cells = stamp.cells.slice();
  const own = (i: number) => cells[i * 2 + 1]! >> 1 === Role.beacon >> 1;
  const all = Array.from({ length: cols * rows }, (_, i) => i);
  if (all.some(own)) {
    for (const i of all)
      if (cells[i * 2 + 1] === Role.beacon + half) cells[i * 2 + 1] = Role.signal;
  } else if (half) {
    const [x, y] = [cols / 2 + (BAR_AT * Math.cos(angle)) / wide, rows / 2 + (BAR_AT * Math.sin(angle)) / tall]; // prettier-ignore
    const apart = (i: number) =>
      cells[i * 2 + 1]! > Role.clear
        ? Math.hypot((i % cols) + 0.5 - x, Math.floor(i / cols) + 0.5 - y)
        : Infinity;
    const at = all.reduce((best, i) => (apart(i) < apart(best) ? i : best));
    [cells[at * 2], cells[at * 2 + 1]] = [42, Role.signal];
  }
  return { cols, rows, cells };
}

/** A thin cable, from the winch to the hook, characters across and down from there. */
export const cableMarks = (across: number, down: number): Mark[] =>
  stringMarks([
    [0.5, 0.5],
    [across + 0.5, down + 0.5],
  ]).map(({ glyph, ...at }, i, { length }) => ({
    ...at,
    // Dots would be lost on the bed.
    glyph: i === length - 1 ? 'J' : glyph === '.' ? '_' : glyph === "'" ? '-' : glyph,
  }));
export const TOW_COLORS = { cable: 0xd6dde6, winch: 0xaab2bd } as const;

/** Bits of glass and lamps fly off where two touch: for how long, s, how far, m, and how many. */
const BURST = { lasts: 0.6, reach: 1.5, bits: 12 } as const;
/**
 * Their color in each picture of it. There are only three, so wherever the bits fly, no place lights up
 * more than twice.
 */
const HOT = [0xffffff, 0xffe9a8, 0xff9a3c] as const;
/** Those in the air so long after it, in characters from there; fewer where one covers much ground. */
export function burstMarks(since: number, seed: number, [wide, tall]: Point): Colored[] {
  const step = Math.floor((since / BURST.lasts) * HOT.length);
  const color = HOT[step];
  if (color === undefined) return [];
  const count = wide < 1 ? BURST.bits : BURST.bits / 2,
    out = Math.max(BURST.reach, tall * 1.2) * Math.sqrt((step + 0.6) / HOT.length);
  const bits = Array.from({ length: count }, (_, i) => {
    const way = ((i + sample(seed, i, 34)) / count) * 2 * Math.PI,
      far = out * (0.45 + 0.55 * sample(seed, i, 35));
    const glyph = "*+'"[Math.min(2, step + (i & 1))]!;
    return { glyph, col: (Math.cos(way) * far) / wide, row: (Math.sin(way) * far) / tall, color };
  });
  return step ? bits : [{ glyph: '*', col: 0, row: 0, color }, ...bits];
}
/**
 * Steam from under a hood, so many m behind the nose: how many puffs at a time, for how long each, s,
 * how fast a wind of strength 1 carries them and they go by themselves, m/s, how far they part, and how
 * wide they are fresh and at last, m.
 */
export const VAPOR = {
  ...{ hood: 0.6, puffs: 4, life: 5, blown: 0.55, drifts: 0.22, spread: 1.2 },
  wide: [0.55, 1.25],
} as const;
/** What it is drawn with, from thin to thick, up close and from where an `o` is somebody on foot. */
const CLOUDY = ['.:~oO', '.:~~'] as const;
/** Thin, it is still as bright as the hood under it, or that would flicker through between two puffs. */
const WHITE = [0x9aa4ac, 0xe2e8ec] as const;
/**
 * The steam over a hood, in characters from there: `steam` 0-1 is how much comes out, and `cos` and
 * `sin` are the way the vehicle heads. It is as thick at each place as the puffs there are together, and each of them
 * comes and goes little by little: so nothing pops up, and no place lights up time and again as they
 * drift over it.
 */
export function steamMarks(
  time: number,
  seed: number,
  steam: number,
  [wide, tall]: Point,
  [cos, sin]: Point,
  wind?: Wind,
): Colored[] {
  const thick = new Map<string, { col: number; row: number; much: number }>();
  for (let i = 0; i < VAPOR.puffs; i++) {
    const turn = time / VAPOR.life + sample(seed, 24, 11) + i / VAPOR.puffs;
    const age = turn % 1;
    const own = (tag: number) => sample(seed, Math.floor(turn) * 8 + i, tag) - 0.5;
    const much = steam * Math.min(1, age / 0.2) * (1 - age);
    const [east, south] = wind?.dir ?? [0, 0];
    const ahead = own(25) * 0.8 + age * VAPOR.life * VAPOR.drifts,
      right = own(26) * VAPOR.spread * (0.4 + age),
      blown = age * VAPOR.life * VAPOR.blown * (wind?.strength ?? 0);
    const [x, y] = [
      cos * ahead - sin * right + east * blown,
      sin * ahead + cos * right + south * blown,
    ];
    // At least a character, wherever its middle is.
    const reach = Math.max(tall, VAPOR.wide[0] + (VAPOR.wide[1] - VAPOR.wide[0]) * age);
    for (let row = Math.ceil((y - reach) / tall); row * tall < y + reach; row++)
      for (let col = Math.ceil((x - reach) / wide); col * wide < x + reach; col++) {
        const near = 1 - Math.hypot(col * wide - x, row * tall - y) ** 2 / reach ** 2;
        if (near <= 0) continue;
        const key = `${col}/${row}`;
        const at = thick.get(key) ?? { col, row, much: 0 };
        at.much += much * near ** 2;
        thick.set(key, at);
      }
  }
  const glyphs = CLOUDY[wide < SIZES[1] ? 0 : 1];
  return [...thick.values()].flatMap(({ col, row, much }) => {
    // Never quite even.
    const at = Math.min(0.999, much * (0.8 + 0.4 * sample(col, row, 27)));
    if (at < 0.12) return [];
    return { glyph: glyphs[Math.floor(at * glyphs.length)]!, col, row, color: mixed(...WHITE, at) }; // prettier-ignore
  });
}
/** How much of a vehicle's end a bump at low speed pushes in, m: least and most, and how far it buckles on. */
const DENT = { least: 0.1, most: 0.75, buckles: 0.7 } as const;
/**
 * What is left of an outline there, up close and where it has only a few characters, which could be an
 * outline themselves; and what of it that is: bare metal most of all, whatever its paint is.
 */
const BITS = ['%x/%~\\"%', '%x%'] as const;
const BARE = [Role.trim, Role.shade, Role.trim, Role.lit] as const;

/**
 * `stamp` of a vehicle with one end crushed, more on one side than on the other: its outline is pushed
 * in there and crooked, its skin buckled, and the lamp of that side is gone.
 */
export function crushed(
  stamp: Stamp,
  angle: number,
  [wide, tall]: Point,
  { length, width }: Pick<Made, 'length' | 'width'>,
  end: Wreck['end'],
  seed: number,
): Stamp {
  const { cols, rows } = stamp;
  const cells = stamp.cells.slice();
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const way = end === 'nose' ? 1 : -1,
    side = sample(seed, 3, 31) < 0.5 ? -1 : 1;
  // How much of its way a character covers.
  const step = Math.max(Math.abs(cos) * wide, Math.abs(sin) * tall);
  /** Whichever character is left that is nearest to where it was hit hardest, if none of them is bent. */
  let [least, corner] = [Infinity, -1];
  const bits = BITS[step * 5 < length ? 0 : 1];
  /** Dice belong to a place on it, so its damage goes with it as it turns. */
  const bend = (i: number, dice: number, spot: number) => {
    const bit = bits.charCodeAt(Math.floor(sample(spot, seed, 33) * bits.length));
    // What happens to look as before would hide it.
    cells[i * 2] = bit === cells[i * 2] ? 37 : bit;
    cells[i * 2 + 1] = BARE[Math.floor(dice * 4)]!;
  };
  for (let i = 0; i < cols * rows; i++) {
    const role = cells[i * 2 + 1]!;
    if (role <= Role.clear) continue;
    const x = ((i % cols) + 0.5 - cols / 2) * wide,
      y = (Math.floor(i / cols) + 0.5 - rows / 2) * tall;
    /** From its end in, and 0-1 across it, from the side that got less of it. */
    const deep = length / 2 - way * (x * cos + y * sin),
      over = Math.min(1, Math.max(0, 0.5 + (side * (y * cos - x * sin)) / width));
    const spot = Math.round(deep / 0.3) * 16 + Math.round(over * 8),
      dice = sample(spot, seed, 32);
    const pushed = DENT.least + (DENT.most - DENT.least) * over ** 1.5;
    if (deep < pushed - step * 0.1 && deep + step < length / 3)
      [cells[i * 2], cells[i * 2 + 1]] = [32, Role.clear];
    else if (deep < pushed + Math.max(DENT.buckles, step) * (0.6 + 0.6 * dice)) {
      // The lamp on the other side still burns.
      if (role >= Role.head && role < Role.beacon && over < 0.4) continue;
      bend(i, dice, spot);
      least = -Infinity;
    } else if (deep - over < least) [least, corner] = [deep - over, i];
  }
  if (corner >= 0 && least > -Infinity) bend(corner, 0, corner);
  return { cols, rows, cells };
}

/** Plastic from the lamps among the glass that lies there. */
export const SHARDS = { red: 0xff5a48, amber: 0xffa23c } as const;
/** What the characters of a thin line turn into where a tire has left all of its rubber. */
const FRESH: Readonly<Record<string, string>> = { '-': '=', "'": '"', '.': '_' };
/**
 * What an accident leaves on the street, `angle` radians clockwise from facing right: two black marks
 * side by side, which wear off, or bits strewn about, of which `look` picks the one that glints.
 */
export function leftStamp(
  { kind, length, width, amount = 1, look = 0 }: WorksThing,
  angle: number,
  [wide, tall]: Point,
): Stamp {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  const cols = Math.max(1, Math.ceil((ax * length + ay * width) / wide)),
    rows = Math.max(1, Math.ceil((ay * length + ax * width) / tall));
  const found = new Map<number, readonly [Role, string]>();
  /** Where a place is, m ahead of the middle and to its right, in characters. */
  const placeOf = (ahead: number, right: number): Point => [
    cols / 2 + (ahead * cos - right * sin) / wide,
    rows / 2 + (ahead * sin + right * cos) / tall,
  ];
  const put = ([col, row]: Point, role: Role, glyph: string) => {
    if (col >= 0 && row >= 0 && col < cols && row < rows)
      found.set(Math.floor(row) * cols + Math.floor(col), [role, glyph]);
  };
  if (kind === 'skid') {
    // From afar both are one.
    const apart = width / (ax * tall + ay * wide) < 1.6 ? 0 : width / 2 - 0.12;
    for (const side of apart ? [-1, 1] : [0])
      // No two wheels lock at the same moment.
      stringMarks([
        placeOf((side > 0 ? 0.42 : 0.5) * -length, side * apart),
        placeOf(length / 2, side * apart),
      ]).forEach(({ glyph, col, row }, i) => {
        if (amount > 0.3 || (i + side) & 1)
          put([col, row], amount > 0.6 ? Role.paint : Role.shade, (amount > 0.6 && FRESH[glyph]) || glyph); // prettier-ignore
      });
  } else {
    const count = Math.ceil(amount * Math.min(14, 3 + (cols * rows) / 3));
    for (let i = 0; i < count; i++) {
      const [ahead, right, dice] = [36, 37, 38].map((tag) => sample(i, 5, tag)) as [number, number, number]; // prettier-ignore
      // More of them near the middle.
      const [u, v] = [ahead, right].map((at) => (at - 0.5) * (0.5 + 0.5 * dice));
      const glints = i % 4 === look;
      put(
        placeOf(u! * length, v! * width),
        dice < 0.25 ? Role.accent : dice < 0.45 ? Role.crown : glints ? Role.lit : Role.paint,
        glints && dice > 0.45 ? '*' : "',.`"[i & 3]!,
      );
    }
  }
  return framed(cols, rows, (col, row) => found.get(row * cols + col));
}

/** What the police wear: their shirt, what is under it, and a dark cap. */
export const OFFICER = {
  ...{ shirt: 0x3f68d0, sleeves: 0x6a90e8, legs: 0x35509c, cap: 0x3148a0 },
} as const;
/**
 * The bright peak of that cap; a phone at the ear; and the legs of who bends down, behind them. Each for
 * those of the `SIZES` (characters.ts) it can be told at.
 */
export const HELD = figuresOf<'cap' | 'call' | 'bent'>(
  'accident',
  String.raw`
$ cap
${`  ) :   h
-
^ : h
  :  
  :  
-
  " :   h
    :    
    :    
=
`
  .repeat(3)
  .slice(0, -3)}
$ call
${`  :  
  :  
= : g
-
  = :   g
-
    :    
    :    
  = :   g
=
`
  .repeat(3)
  .slice(0, -3)}
$ bent
/     : u    
=     : u    
\     : u    
-
      :      
      :      
/   \ : u   u
-
      :      
      :      
      :      
/     : u    
 /    :  u   
=
=   : u  
-
    :    
    :    
 "  :  u 
-
    :    
    :    
/   : u  
`,
);
