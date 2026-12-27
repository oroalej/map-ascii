/**
 * What moves, in characters: each vehicle, person and animal as a small drawing of whole characters,
 * its stamp. A vehicle or a boat is drawn from its plan (life/vehicles.ts), seen from above, at its
 * real size and turned the way it heads: its outline runs along its sides, and inside are its roof,
 * its glass and its load. Motorcycles, people, animals and stalls are too small for that, so they
 * are drawn by hand below, from above as well: a person is a head between two shoulders, which lie
 * across the way they walk.
 */
import type { PeddlerServing } from '@atlas/shared';
import { SERVED } from '../characters';
import type { BirdSpecies } from '../life/birds';
import { isEmergencyCraft } from '../life/emergency';
import type { CarrierFigure, PersonFigure } from '../life/people';
import { VEHICLES, type CraftType, type PeddlerCraft, type VehicleSpec } from '../life/vehicles';
import { letter } from '../shaders/drawings';
import { ANIMALS } from './figures/animals';
import { PEOPLE } from './figures/people';
import { RIDES } from './figures/rides';
import { STALLS } from './figures/stalls';

/** What a character of a stamp is, which picks its color (shaders/drawings/agents.ts). */
export const Role = {
  /** Not part of it. */
  none: 0,
  /**
   * Nothing drawn, but the ground is kept clear of it, so it stands apart. With a character it is
   * the road in the light of a brake lamp (`:`), of one to reverse by (`.`) or of blinking headlights
   * (`+`), which shows in the dark.
   */
  clear: 1,
  /** In its paint: a body, a shirt, a coat, feathers. */
  paint: 2,
  roof: 3,
  glass: 4,
  /** Racks, loads, booms: its paint, greyed. */
  trim: 5,
  /** Its second color: a jeepney's stripes, an awning's. */
  accent: 6,
  wheel: 7,
  skin: 8,
  /** Small or low: its paint, dimmed. */
  faint: 9,
  /** Horns, foam, an umbrella's ribs. */
  pale: 10,
  /** A beak, a candle's flame. */
  beak: 11,
  /** Lamps on its left; those on its right are one more. */
  head: 12,
  tail: 14,
  beacon: 16,
  /** Its third color: hair or a hat, a helmet, a load. */
  crown: 18,
  /** Its paint in the light, and turned from it. */
  lit: 19,
  shade: 20,
  /** Foam, steam and a flame, which never hold still (shaders/drawings/agents.ts). */
  foam: 21,
  steam: 22,
  flame: 23,
  /** Its second color, dimmed: legs, a strap. */
  under: 24,
  /** A fan, turning; and cloth in its third color, which ripples as it drives. */
  spin: 25,
  cloth: 26,
  /** A blinker while it is lit, beside whom it belongs to, or a lit wand, and a brake lamp (`lamped`). */
  signal: 27,
  brake: 28,
  /** Its paint, shining by itself: a window that has just been lit. */
  glow: 29,
  /** An animal's eyes in the visitor's flashlight, in its second color (`eyed`). */
  eyes: 30,
  /** What a vendor sold them, in one of `SERVED_COLORS`. */
  food: 31,
  /**
   * Ground in the light of a lamp, from its paint close by to its second color. Its character is only
   * a number, of `LETTERS`: 9 at the lamp, 0 where the light ends.
   */
  pool: 32,
  /** Its second color, on a wall away from the light. */
  wall: 33,
  /** Headlights while they blink (`lamped`). */
  flash: 34,
  /** A lamp behind while it backs up (`lamped`). */
  reverse: 35,
  /** The street behind it, seen from afar (`trailed`): it hides nobody, and gives way to everybody. */
  trail: 36,
} as const;
export type Role = number;

export type Stamp = {
  cols: number;
  rows: number;
  /** A character code and a role for each, row by row. */
  cells: Uint8Array;
  /** Where those of them are that take up room, once somebody has asked (beside.ts `placesOf`). */
  places?: readonly number[];
};

/** Lines by the way a craft lies on the screen: along it, and from side to side. */
const LEANS = '-|/\\',
  ACROSS = '|-\\/';
/**
 * The letters of a plan (life/vehicle-plans.ts): what each is, and what draws it, one character or
 * one for each of `LEANS`. A small letter is thin: it is one character at any size.
 */
const PARTS: Readonly<Record<string, readonly [Role, string]>> = {
  B: [Role.paint, '='],
  R: [Role.roof, '#'],
  G: [Role.glass, ':'],
  V: [Role.glass, ACROSS],
  Q: [Role.glass, ':'],
  H: [Role.head, '*'],
  T: [Role.paint, '='],
  D: [Role.trim, '+'],
  L: [Role.trim, '+'],
  A: [Role.accent, '='],
  W: [Role.wheel, 'o'],
  E: [Role.faint, '.'],
  P: [Role.lit, '='],
  I: [Role.trim, LEANS],
  X: [Role.crown, '#'],
  K: [Role.crown, '%'],
  O: [Role.crown, 'O'],
  Y: [Role.crown, LEANS],
  Z: [Role.cloth, '='],
  C: [Role.accent, '+'],
  F: [Role.pale, '#'],
  N: [Role.trim, '#'],
  s: [Role.shade, ACROSS],
  r: [Role.trim, ACROSS],
  z: [Role.cloth, ACROSS],
  x: [Role.under, ACROSS],
  n: [Role.pale, ACROSS],
  v: [Role.spin, '+'],
  h: [Role.trim, 'O'],
  e: [Role.skin, '"'],
  d: [Role.shade, '='],
  m: [Role.lit, '^'],
};

/** `at` drawn with a margin of cleared ground round it, a character wide. */
export function framed(
  cols: number,
  rows: number,
  at: (col: number, row: number) => readonly [Role, string] | undefined,
): Stamp {
  const wide = cols + 2;
  const cells = new Uint8Array(wide * (rows + 2) * 2);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const [role, glyph] = at(col, row) ?? [Role.none, ''];
      if (role === Role.none) continue;
      const here = ((row + 1) * wide + col + 1) * 2;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const near = here + (dy * wide + dx) * 2;
          if (cells[near + 1]) continue;
          cells[near] = 32;
          cells[near + 1] = Role.clear;
        }
      cells[here] = glyph.charCodeAt(0);
      cells[here + 1] = role;
    }
  return { cols: wide, rows: rows + 2, cells };
}

/** Of somebody who sits or stands on a craft: `o` in its plan. */
const HEAD = [Role.skin, '@'] as const;
/** From how many meters a character on, shoulders are no more than a character with the head. */
export const SHOULDERS = 0.45;
/** How far to its sides a hull reaches `u` of the way along it, stern to bow, as a share of its width. */
const hull = (u: number) => 1 - Math.abs(2 * u - 1) ** 2.4;
/** Boats' hulls as a share of their width; a banca's is slender, between its outriggers. */
const HULLS: Partial<Record<CraftType, number>> = {
  rowboat: 1,
  motorboat: 1,
  voyador: 1,
  baroto: 1,
  sailboat: 1,
  banca: 0.36,
};
/** How far apart the rungs of a fire truck's ladder (`J` in a plan) are drawn, m, if there is room. */
const LADDER = 0.8;
/**
 * What a craft is once it is a single character, heading right, down, left and up. Those on foot are an
 * `o`, so none of these is: a car is a taller, heavier mark, one on two wheels points where it goes, and
 * of one with a sidecar the stem is the motorcycle and the bowl its cab, on the right of it. From so many
 * m a character, `cab`, that is too much to tell.
 */
const SINGLE = { car: '0000', wheels: '>v<^', sidecar: 'dqpb', cab: 4 } as const;
const singleOf = (craft: CraftType, wide: number) =>
  craft === 'motorcycle' || craft === 'bicycle'
    ? SINGLE.wheels
    : (craft === 'tricycle' || craft === 'pedicab') && wide < SINGLE.cab
      ? SINGLE.sidecar
      : SINGLE.car;
/** A line as steep as this on the screen, `dx` and `dy` in meters. */
const leanOf = (dx: number, dy: number) =>
  LEANS[Math.abs(dy) < 0.35 * Math.hypot(dx, dy) ? 0 : Math.abs(dx) < 0.25 * Math.hypot(dx, dy) ? 1 : dx * dy < 0 ? 2 : 3]!; // prettier-ignore

export type Made = Pick<VehicleSpec, 'length' | 'width' | 'fine' | 'plan'> & {
  /** Its front is as flat as its back. */
  square?: true;
};
/**
 * A craft from its plan, `angle` radians clockwise from facing right, a character covering `wide` by
 * `tall` m. `look` picks one of its close-up plans, and `foam` trails behind a boat under way. What
 * faces the upper left is in the light. `stroke` is where a rower has their oars, ahead or behind, and
 * `made` is what it is made like if that isn't as its kind is: a part of it, or one that lacks a part.
 */
export function craftStamp(
  craft: CraftType,
  look: number,
  angle: number,
  [wide, tall]: readonly [number, number],
  foam = false,
  stroke = 0,
  made: Made = VEHICLES[craft],
): Stamp {
  const { length, width, fine, plan: coarse } = made;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  // A character across it, and along it, m; and how far along it a thin part of it reaches.
  const across = ax * tall + ay * wide,
    along = ax * wide + ay * tall,
    thin = Math.max(ax * wide, ay * tall) * (ax < 0.25 || ay < 0.35 ? 0.5 : 0.4);
  // One that is only a character or two leaves none to be seen.
  const wake = foam && length > along * 3;
  const beam = HULLS[craft],
    lit = isEmergencyCraft(craft) || craft === 'towtruck';
  // Three characters across have room for an outline, and two for what is inside; less, and it is
  // all one body.
  const broadly = (width * (beam ?? 1)) / across;
  const outlined = broadly >= (beam ? 2.2 : 2.7);
  // What a garbage truck is shows from its outline on: before that, in how it is made in the large.
  // A long one's plan goes by the zoom alone, or a truck would change its load halfway round a corner.
  const garbage = craft === 'garbagetruck',
    evenly = !beam && length > 6 ? (2 * width) / (wide + tall) : broadly;
  const plan =
    ((beam ? outlined : evenly >= (garbage ? 2.7 : 1.6)) && fine?.[look % fine.length]) || coarse;
  // A small one takes every character it covers a good part of.
  const more = outlined ? 0 : wide * 0.4;
  // A slender one is still a character across, or it would have gaps.
  const broad = Math.max(width + more, across * 0.95);
  const oars = craft === 'rowboat' && outlined;
  const reach = oars ? 2.6 : wake ? 1.6 : 1;
  const [spanX, spanY] = [length * (wake ? 2.2 : 1), width * reach];
  const cols = Math.max(1, Math.round((ax * spanX + ay * spanY) / wide));
  const rows = Math.max(1, Math.round((ay * spanX + ax * spanY) / tall));
  // Which way its sides lean on the screen, and what runs from one to the other.
  const lean = leanOf(cos, sin);
  // Halfway between two of them is always the same one, or a line of them would be a mix of both.
  const quarter = ax > ay - 0.01 ? (cos > 0 ? 0 : 2) : sin > 0 ? 1 : 3;
  const way = LEANS.indexOf(lean);
  const drawnAs = ([role, glyphs]: readonly [Role, string]): readonly [Role, string] => [
    role,
    glyphs[way] ?? glyphs[0]!,
  ];

  /** Its foam, oars and outriggers, `u` along it and `out` from its middle, m. */
  const beside = (u: number, out: number, side: number): readonly [Role, string] | undefined => {
    const half = (width * (beam ?? 1)) / 2;
    if (wake && u < 0) {
      if (u < -0.55) return undefined;
      const back = -u * length;
      // Two crests that part, and between them the ripples it leaves across its way.
      if (Math.abs(out - half * 0.5 - back * 0.22) < across / 2) return [Role.foam, '~'];
      const ripple = Math.abs((back % 1.3) - 0.65) < thin && u > -0.4;
      return ripple && out < half * 0.5 + back * 0.22
        ? [Role.foam, u > -0.1 ? 'o' : '.']
        : undefined;
    }
    if (oars) {
      const pull = stroke ? -0.75 : 0.75;
      const far = out / width;
      if (far < 1.2 && far > 0.4 && Math.abs((u - 0.5) * length - pull * (far - 0.3)) < thin)
        return far > 0.85
          ? [Role.pale, '0']
          : [Role.trim, leanOf(pull * cos - side * 0.9 * sin, pull * sin + side * 0.9 * cos)];
    }
    if (beam && beam < 1) {
      // An outrigger down each side, on two booms.
      if (Math.abs(out - width * 0.43) < across * 0.5 && u > 0.12 && u < 0.88)
        return [Role.trim, lean === '-' ? '=' : lean];
      if (out < width * 0.43 && Math.abs(Math.abs(u - 0.5) - 0.18) * length < thin)
        return [Role.trim, ACROSS[way]!];
    }
    // The water it pushes aside.
    return wake && u > 0.72 && u < 0.97 && out > half * 0.4 && out < half * hull(u) + across
      ? [Role.foam, u > 0.85 ? "'" : '.']
      : undefined;
  };

  const partAt = (col: number, row: number): readonly [Role, string] | undefined => {
    const x = (col + 0.5 - cols / 2) * wide,
      y = (row + 0.5 - rows / 2) * tall;
    const u = (x * cos + y * sin) / (length + more) + 0.5;
    const v = (y * cos - x * sin) / broad + 0.5;
    const off = Math.abs(2 * v - 1);
    if (u >= 1) return undefined;
    if (u < 0 || v < 0 || v >= 1 || (beam && off > hull(u) * beam + (beam < 1 ? 0 : 0.1)))
      return beam ? beside(u, (off * broad) / 2, v < 0.5 ? -1 : 1) : undefined;
    // From either side to the middle, so both sides are the same; one only two characters across
    // shows more of its roof than of its sides.
    const edge = Math.min(v, 1 - v);
    const from = Math.floor((outlined || plan === coarse ? edge : 0.2 + edge * 0.6) * plan.length);
    const strip = plan[v < 0.5 ? from : plan.length - 1 - from]!;
    let at = Math.floor(u * strip.length);
    while (strip[at]! > 'Z') at++;
    let letter = strip[at]!;
    if (outlined) {
      const [first, last] = [u - thin / length, u + thin / length].map(
        (end) => end * strip.length - 0.5,
      );
      for (at = Math.max(0, Math.ceil(first!)); at < last!; at++)
        if (strip[at]! > 'Z') letter = strip[at]!;
    }
    if (craft === 'firetruck' && strip.includes('L')) {
      // Its light bar never falls between two characters. And right in its middle, which from afar is
      // all of it, the two halves of that are one behind the other, so that both are to be seen.
      const ahead = u - (strip.indexOf('L') + strip.lastIndexOf('L') + 1) / 2 / strip.length;
      if (letter === 'L' || Math.abs(ahead) * length <= thin)
        return [Role.beacon + +((Math.abs(v - 0.5) < 0.05 ? ahead : v - 0.5) > 0), '*'];
    }
    if (letter === 'L' && lit) return [Role.beacon + (v > 0.5 ? 1 : 0), '*'];
    if (letter === 'J') {
      // The rungs of a ladder are evenly apart at any size. Close up its rails show between them, and
      // further away what it lies on, so that it stays a ladder and not a stripe.
      const apart = Math.max(2, Math.round(LADDER / along));
      const rung = Math.floor((u * (length + more)) / along) % apart === 1;
      const glyph = way > 1 ? '#' : rung ? (way ? 'H' : '|') : way ? '|' : '=';
      return [rung || outlined ? Role.pale : Role.paint, glyph];
    }
    // Which of the two lamps it is goes by its side.
    if (letter === 'H') return [Role.head + (v > 0.5 ? 1 : 0), PARTS.H![1]];
    // A windshield bulges ahead.
    if (letter === 'V' && way < 2) return [Role.glass, v < 0.5 === !way ? '\\' : '/'];
    if (letter === 'o') return HEAD;
    const part = PARTS[letter] ?? (beam ? PARTS.B : undefined);
    return part && (letter === 'm' || letter === 'Q' ? part : drawnAs(part));
  };

  const parts = Array.from({ length: cols * rows }, (_, i) =>
    partAt(i % cols, Math.floor(i / cols)),
  );
  const has = (col: number, row: number) => {
    const part = col >= 0 && row >= 0 && col < cols && row < rows && parts[row * cols + col];
    return !!part && part[0] !== Role.foam;
  };
  // A single character sticking out of a turned one is a splinter.
  if (plan !== coarse && !beam && way > 1)
    for (let i = 0; i < parts.length; i++) {
      const [col, row] = [i % cols, Math.floor(i / cols)];
      const [near, over] = [
        +has(col - 1, row) + +has(col + 1, row),
        +has(col, row - 1) + +has(col, row + 1),
      ];
      if (near + over < 2) parts[i] = undefined;
    }
  /** Whichever character is nearest to a place, `u` m ahead of its middle and `v` m to its right. */
  const nearest = (u: number, v: number) => {
    const x = (u * cos - v * sin) / wide + cols / 2 - 0.5,
      y = (u * sin + v * cos) / tall + rows / 2 - 0.5;
    const apart = (i: number) => Math.hypot((i % cols) - x, Math.floor(i / cols) - y);
    let at = 0;
    for (let i = 0; i < parts.length; i++) if (parts[i] && apart(i) < apart(at)) at = i;
    return at;
  };
  /** Whether one sees more of whoever sits or stands on it than their heads. */
  const close = wide < SHOULDERS;
  // Whoever is at the oars or the rudder is there even where they would fall between two characters.
  const helm = beam && (outlined || close) ? fine?.[look % fine.length]!.find((strip) => strip.includes('o')) : undefined; // prettier-ignore
  if (helm && !parts.includes(HEAD))
    parts[nearest(((helm.indexOf('o') + 0.5) / helm.length - 0.5) * length, 0)] = HEAD;
  // At the back of a garbage truck its crew ride along, or there are bags in it.
  const aboard = new Set<number>();
  // Room for a shoulder behind the head, where that is what is behind it on the screen.
  const inward = close && !look && ax > ay ? 3 : 1;
  if (garbage)
    for (const side of [-0.25, 0.25])
      aboard.add(nearest((inward * along - length) / 2, side * width));
  // Nobody is on a roller that only stands by.
  if (craft === 'roller' && !look && length > along * 2.2) aboard.add(nearest(0, 0));
  // A shoulder to each side of every head; but not of the bags of a truck that is open.
  const shoulders = new Set<number>();
  if (close && !(garbage && look)) {
    // A head is one character, however many it would cover.
    const heads = parts.flatMap((part, i) =>
      aboard.has(i) || (part === HEAD && (i % cols === 0 || parts[i - 1] !== HEAD)) ? [i] : [],
    );
    for (const at of heads)
      for (const next of [at - 1, at + 1])
        if (Math.floor(next / cols) === Math.floor(at / cols) && !heads.includes(next))
          shoulders.add(next);
  }
  // One lamp at each corner, whichever character is nearest to it.
  const lamps = new Map<number, Role>();
  // At a character or two its paint is all there is to see.
  if (coarse[0]!.startsWith('T') && length > along * 2.2)
    for (const [end, role] of [
      [1, Role.head],
      [-1, Role.tail],
    ] as const)
      for (const side of [-1, 1]) {
        const at = nearest((end * (length - along)) / 2, (side * (width - across)) / 2);
        // A tiny one shows only which end is its front.
        if (length / along > 6 || end > 0) lamps.set(at, role + (side > 0 ? 1 : 0));
      }
  const coach = craft === 'coach';
  return framed(cols, rows, (col, row) => {
    const part = parts[row * cols + col];
    if (shoulders.has(row * cols + col)) return [Role.accent, '8'];
    if (!part || part[0] === Role.foam) return part;
    if (cols * rows > 1 && aboard.has(row * cols + col))
      return [Role.crown, look ? '&' : wide < 0.9 ? '@' : 'o'];
    const lamp = lamps.get(row * cols + col);
    if (lamp && outlined) return [lamp, lamp < Role.tail ? '*' : ':'];
    const [left, right, up, down] = [
      !has(col - 1, row),
      !has(col + 1, row),
      !has(col, row - 1),
      !has(col, row + 1),
    ];
    let [role, glyph] = part;
    const edge = left || right || up || down;
    if (role === Role.wheel && !outlined) [role, glyph] = PARTS.B!;
    if (glyph === '*' && !outlined) glyph = '=';
    if ((beam && role !== Role.paint && role !== Role.accent) || role >= Role.beacon && role < Role.crown) return part; // prettier-ignore
    // From far away there is no more to it than what it is, and which way it goes.
    if (cols * rows === 1) return [role, singleOf(craft, wide)[quarter]!];
    const side = left !== right;
    // How far it faces the light.
    const light = +left + +up - +right - +down;
    if (role === Role.wheel || role === Role.skin) return [lamp ?? role, glyph];
    // A mirror sticks out; and its front is round or pointed, its back is not. Another car goes on ahead
    // of a coach.
    if (glyph === '^') glyph = way > 1 ? 'o' : way ? (left ? '{' : '}') : up ? '^' : 'v';
    else if (left && right)
      glyph = up ? (beam || (quarter > 1 && !coach) ? '^' : 'n') : down ? (beam || (quarter < 2 && !coach) ? 'v' : 'u') : glyph; // prettier-ignore
    else if (side && up && down)
      glyph = beam ? (left ? '<' : '>') : left ? (cos < 0 && !coach ? '(' : '[') : cos < 0 || coach ? ']' : ')'; // prettier-ignore
    // A small roller is its two drums.
    else if (side && (up || down))
      glyph = craft === 'roller' && !outlined ? '=' : up === left ? '/' : '\\'; // prettier-ignore
    else if (side)
      glyph = way
        ? lean
        : cos > 0 === right && length < 8 && !made.square
          ? right
            ? ')'
            : '('
          : '|';
    else if (outlined && (up || down)) glyph = up ? '-' : '_';
    if (role === Role.paint || role === Role.roof) {
      if (edge) role = light > 0 ? Role.lit : light < 0 && outlined ? Role.shade : Role.paint;
      else if (role === Role.roof && outlined) {
        // A roof stands over the glass round it, so the light catches its near edges.
        const near = [parts[row * cols + col - 1], parts[(row - 1) * cols + col]];
        if (near.some((next) => next![0] === Role.glass || next![0] === Role.paint))
          role = Role.lit;
      }
    } else if (role === Role.glass && edge && plan === coarse) role = Role.paint;
    // Whatever is on it, the end of a small one is its paint.
    else if (role === Role.pale && plan === coarse && (way === 1 ? up !== down : side))
      role = Role.paint;
    return [lamp ?? role, glyph];
  });
}

/** How many characters of its street a craft far away trails in its color. */
const TRAIL = 2;
/**
 * `stamp`, with the street behind it in its color for a character or two: from so far away it takes a
 * second to the next character, and this tells that it drives, and where to. Its middle stays where it is.
 */
export function trailed(stamp: Stamp, angle: number, tall: number): Stamp {
  const cols = stamp.cols + 2 * TRAIL,
    rows = stamp.rows + 2 * TRAIL;
  const cells = new Uint8Array(cols * rows * 2);
  // One character on along its way.
  const far = Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)) / tall);
  const [dx, dy] = [Math.cos(angle) / far, Math.sin(angle) / tall / far];
  let rear = [0, 0],
    least = Infinity;
  for (let row = 0; row < stamp.rows; row++)
    for (let col = 0; col < stamp.cols; col++) {
      const from = (row * stamp.cols + col) * 2,
        to = ((row + TRAIL) * cols + col + TRAIL) * 2;
      cells.set(stamp.cells.subarray(from, from + 2), to);
      const along = col * dx + row * tall * dy * tall;
      if (stamp.cells[from + 1]! > Role.clear && along < least)
        [least, rear] = [along, [col + TRAIL, row + TRAIL]];
    }
  const lean = Math.abs(dy) < 0.5 ? 0 : Math.abs(dx) < 0.35 ? 1 : dx * dy < 0 ? 2 : 3;
  const glyph = LEANS.charCodeAt(lean);
  for (let step = 1; step <= TRAIL; step++) {
    const at = ((rear[1]! - Math.round(dy * step)) * cols + rear[0]! - Math.round(dx * step)) * 2;
    if (cells[at + 1]! <= Role.clear) [cells[at], cells[at + 1]] = [glyph, Role.trail];
  }
  return { cols, rows, cells };
}

/** What each character of a drawing by hand is, by the letter on its right. */
const ROLES: Readonly<Record<string, Role>> = {
  ' ': Role.none,
  p: Role.paint,
  r: Role.roof,
  g: Role.glass,
  t: Role.trim,
  a: Role.accent,
  w: Role.wheel,
  s: Role.skin,
  f: Role.faint,
  h: Role.pale,
  b: Role.beak,
  H: Role.head,
  c: Role.crown,
  l: Role.lit,
  d: Role.shade,
  F: Role.foam,
  S: Role.steam,
  L: Role.flame,
  u: Role.under,
  G: Role.glow,
  e: Role.food,
  o: Role.pool,
  A: Role.signal,
  // Takes away what is under it, whatever its character (`layered`).
  x: Role.clear,
};
const swaps = (pairs: string): Readonly<Record<string, string>> =>
  Object.fromEntries([...pairs].map((glyph, i) => [glyph, pairs[i ^ 1]!]));
/** What a character turns into when it is seen from the other side. */
const LEFT_RIGHT = swaps('/\\()<>[]{}db');
const UP_DOWN: typeof LEFT_RIGHT = { ...swaps(`/\\',_"^vnuAVi!`), '.': "'" };

/** A drawing, and beside it what its characters are (`ROLES`). */
export type Art = readonly (readonly [string, string])[];
/** What someone wears or holds, laid over them (`layered`). */
export type Worn =
  | 'hat'
  | 'backpack'
  | 'bag'
  | 'cane'
  | 'phone'
  | 'candle'
  | 'sack'
  | PeddlerServing
  | 'buckets'
  | 'bands'
  | CarrierFigure;
type FowlFigure =
  | `rooster${'' | '-pecks' | '-crows' | '-sleeps'}`
  | `hen${'' | '-pecks' | '-sleeps' | '-flaps'}`
  | 'chick';
export type FigureName =
  | PersonFigure
  | 'idle'
  | 'child-idle'
  | 'haul'
  | 'wave'
  | 'wave-one'
  | 'hang'
  | 'fisher'
  | Worn
  | 'dog'
  | 'dog-sit'
  | 'dog-lie'
  | 'dog-purr'
  | 'cat'
  | 'cat-sit'
  | 'cat-groom'
  | 'cat-lie'
  | 'cat-purr'
  | 'carabao'
  | 'carabao-bath'
  | 'hand-tractor'
  | 'cart'
  | PeddlerCraft
  | 'parasol'
  | Exclude<BirdSpecies, 'duck'>
  | 'maya-sits'
  | 'pigeon-sits'
  | 'egret-sits'
  | 'duck-sits'
  | FowlFigure
  | 'andas'
  | 'flag'
  | 'drum'
  | 'bugle'
  | 'tricycle'
  | 'motorcycle'
  | 'bicycle'
  | 'pedicab'
  | 'ball';

/**
 * Drawn by hand, from above. Each has its closest drawings first, then (after each `=`) smaller ones
 * and marks of a character or two (`SIZES`, characters.ts); `-` parts the steps it takes. As many of a
 * size as it has facings (`facingsOf`), or more, turn the way it heads: first those facing right,
 * then as many up the screen, and up and to the right. What turns finer goes on with those between
 * the first and the third, those between the third and the second, and from there round to the left.
 * The middle of its box is put where it is, so blank columns beside it keep it in place as it turns.
 * A character's place in its box tells how near the head it is: `_` and `.` in the row above hug it,
 * and so do `"` and `'` in the row below.
 */
const DRAWN = PEOPLE + ANIMALS + RIDES + STALLS;
/**
 * One of a flock up close, by the character it is from further off (wildlife/swallows.ts): with its
 * wings swept back, and as it beats them. Each is the same on both sides of its way.
 */
export const FLOCKING: Readonly<Record<string, readonly (readonly string[])[]>> = {
  '^': [['/^\\'], ['-^-']],
  v: [['\\v/'], ['-v-']],
  '>': [
    ['\\ ', ' >', '/ '],
    [' |', ' >', ' |'],
  ],
  '<': [
    [' /', '< ', ' \\'],
    ['| ', '< ', '| '],
  ],
  '-': [['---']],
  '|': [['|', '|']],
  '/': [[' /', '/ ']],
  '\\': [['\\ ', ' \\']],
};
/** The ways a drawing by hand faces, when it has any: the rest are these, turned (`artStamp`). */
export const FACINGS = 3;
/**
 * What rides the roads turns twice as fine, or it would drive aslant on most of them. A tricycle's or a pedicab's
 * sidecar is always on its right, so mirroring it won't do: half a turn of it is drawn.
 */
const FINER: Partial<Record<FigureName, number>> = {
  motorcycle: 5,
  bicycle: 5,
  tricycle: 8,
  pedicab: 8,
};
export const facingsOf = (name: FigureName | Figure) =>
  (typeof name === 'string' && FINER[name]) || FACINGS;
export const sizesOf = (name: FigureName | Figure): Sizes =>
  typeof name === 'string' ? ARTS[name] : name.sizes;
/** A figure's drawings for each of the `SIZES` it has any for, each a list. */
export type Sizes = readonly (readonly Art[])[];
/**
 * Drawings by hand as they are written down, by name and by size, each a list: a name after each
 * `$`, a size after each `=`, a step after each `-`, and on a line its characters, ` : ` and what
 * colors them.
 */
export const artsOf = <Name extends string>(text: string) =>
  Object.fromEntries(
    text
      .replaceAll('\n\n', '\n')
      .replace(/\n+$/, '')
      .split('\n$ ')
      .slice(1)
      .map((drawn) => {
        const [name, ...lines] = drawn.split('\n');
        const sizes = lines.join('\n').split('\n=\n');
        return [
          name,
          sizes.map((arts) =>
            arts.split('\n-\n').map((art) => art.split('\n').map((line) => line.split(' : '))),
          ),
        ];
      }),
  ) as unknown as Record<Name, Sizes>;

/** By name and by size, each a list. */
export const ARTS = artsOf<FigureName>(DRAWN);
// What was bought is held as a candle is, and is one character at any size.
for (const [name, [glyphs]] of Object.entries(SERVED))
  ARTS[name as PeddlerServing] = Array(4).fill(
    ARTS.candle[0]!.map((art, facing) =>
      art.map(([at, role]) => [at.replace('*', glyphs[facing]!), role.replace('L', 'e')]),
    ),
  );

/**
 * A figure that comes with whoever draws it and not with the map, so that what only a few places
 * have is loaded there (fields/figures.ts). It turns as the others do (`FACINGS`).
 */
export type Figure = {
  key: string;
  sizes: Sizes;
  /** Somebody on their way, whose hands and feet can go by themselves (movers/gait.ts). */
  walks?: boolean | Walks;
};
export type Walks = {
  child?: boolean;
  /** Whether their hands are. */
  busy?: boolean;
  /**
   * For whoever is drawn as they stand on a stage that leans, the same whichever way they head: which
   * eighth of a turn that is, and how many characters their head is from their feet.
   */
  leans?: { way: number; head: readonly [across: number, down: number] };
};
/** The figures of a text, each known by `of` and its name. */
export const figuresOf = <Name extends string>(of: string, text: string) =>
  Object.fromEntries(
    Object.entries(artsOf(text)).map(([name, sizes]) => [name, { key: `${of}:${name}`, sizes }]),
  ) as Record<Name, Figure>;
/** One of them as part of an agent (`VisibleAgent.drawn`). */
export type Drawn = {
  figure: Figure;
  /** Which of its steps it is at. */
  step?: number;
  /** What its paint, its accent and its crown are, 0xRRGGBB: those left out are as the first. */
  colors: readonly [paint: number, accent?: number, crown?: number];
  /** Where it is, m ahead of the agent and to its right. */
  at?: readonly [ahead: number, right: number];
  /** It leaves what is right beside it alone. */
  bare?: true;
  /** How tall it is, m, for the shadow it casts: somebody's own is as long as they are. */
  tall?: number;
};

/** Drawings laid over the first, all round the same middle: each an odd number of characters across. */
export function layered(arts: readonly Art[]): Art {
  const cols = Math.max(...arts.map((art) => art[0]![0].length)),
    rows = Math.max(...arts.map((art) => art.length));
  const all = Array.from({ length: rows }, () => [0, 1].map(() => Array<string>(cols).fill(' ')));
  for (const art of arts)
    art.forEach((sides, row) =>
      sides.forEach((side, i) =>
        [...side].forEach((letter, col) => {
          if (sides[1][col] === ' ') return;
          const line = all[row + (rows - art.length) / 2]![i]!;
          line[col + (cols - side.length) / 2] = letter;
        }),
      ),
    );
  return all.map(([glyphs, roles]) => [glyphs!.join(''), roles!.join('')]);
}

/**
 * What burns on a vehicle: its blinkers, `tails` lamps behind, whether it brakes or backs up, and
 * whether its headlights `flash` right now. With `ends` of 1 it is a few characters in all: it blinks
 * in front only, where its own corner turns amber too.
 */
export type Lamps = {
  left?: boolean;
  right?: boolean;
  ends?: 1 | 2;
  tails?: 0 | 1 | 2;
  brake?: boolean;
  flash?: boolean;
  reverse?: boolean;
};
/** Turns the characters of a stamp into their places among the map's, as the sheet has them. */
export function toLetters(cells: Uint8Array): void {
  for (let i = 0; i < cells.length; i += 2)
    if (cells[i + 1]) cells[i] = letter(String.fromCharCode(cells[i]!));
}
/** What a blinker beside a vehicle is drawn with, and whether a character on the sheet is one. */
const BLINKER = letter('*');
export const isBlinker = ({ cells }: Stamp, at: number) =>
  cells[at * 2] === BLINKER && cells[at * 2 + 1] === Role.signal;
/** Whether a character is a shoulder of whoever rides it, and not a part of what they ride. */
const isShoulder = (glyph: number, role: Role) =>
  glyph === 56 && (role === Role.accent || role === Role.under);

/**
 * `stamp` with its `lamps`, for a vehicle heading `angle` radians clockwise from facing right, in
 * characters `tall` times as high as they are wide. A blinker stands right beside it, front and rear:
 * one character that changes its color would be lost on it, and a motorcycle has none to spare.
 * As it brakes its whole rear lights up, heavy where a tail lamp is small, and the road behind it; as it
 * backs up, only the two corners there. One character alone has no rear to light. As its headlights
 * flash its two front corners do, and the road right before each.
 */
export function lamped(stamp: Stamp, angle: number, tall: number, lamps: Lamps): Stamp {
  // One more all round, so a blinker too is kept clear of the ground.
  const cols = stamp.cols + 2,
    rows = stamp.rows + 2;
  const cells = new Uint8Array(cols * rows * 2);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  /** How far along it a character is, and how far to its right, in characters. */
  const placeOf = (i: number): [number, number] => {
    const x = (i % cols) - (cols - 1) / 2,
      y = (Math.floor(i / cols) - (rows - 1) / 2) * tall;
    return [x * cos + y * sin, y * cos - x * sin];
  };
  const body: number[] = [];
  for (let row = 0; row < stamp.rows; row++)
    for (let col = 0; col < stamp.cols; col++) {
      const from = (row * stamp.cols + col) * 2,
        to = (row + 1) * cols + col + 1;
      cells[to * 2] = stamp.cells[from]!;
      cells[to * 2 + 1] = stamp.cells[from + 1]!;
      if (stamp.cells[from + 1]! > Role.clear) body.push(to);
    }
  /** Whether it is the head or a shoulder of whoever rides it: neither has a lamp. */
  const isRider = (i: number) =>
    cells[i * 2] === 64 || isShoulder(cells[i * 2]!, cells[i * 2 + 1]!);
  const own = body.filter((i) => !isRider(i)),
    metal = own.length ? own : body;
  const [along, across] = [0, 1].map((axis) => body.map((i) => placeOf(i)[axis as 0 | 1]));
  const [rear, front] = [Math.min(...along!), Math.max(...along!)];
  const [left, right] = [Math.min(...across!), Math.max(...across!)];
  /** Which of `among` is nearest to a place, `u` along it and `v` to its right. */
  const nearest = (among: readonly number[], u: number, v: number) => {
    const apart = (i: number) => {
      const [a, b] = placeOf(i);
      return Math.hypot(a - u, b - v);
    };
    return among.reduce((best, i) => (apart(i) < apart(best) ? i : best));
  };
  // A character's own reach along its way, and across it.
  const reach = Math.abs(cos) + Math.abs(sin) * tall,
    step = Math.abs(cos) * tall + Math.abs(sin);
  const [dx, dy] = [Math.round(cos), Math.round(sin)];
  /** Where the character right behind one is kept. */
  const behind = (i: number) => (i - dy * cols - dx) * 2;
  /** Puts a character of the road behind one in its light. */
  const shines = (i: number, glyph: number) => {
    const back = behind(i);
    if (cells[back + 1]! <= Role.clear) [cells[back], cells[back + 1]] = [glyph, Role.clear];
  };
  if (lamps.brake) {
    const ends = new Set([left, right].map((side) => nearest(metal, rear, side)));
    // Its two corners, and whatever else has nothing behind it.
    let lit = body.filter(
      (i) => ends.has(i) || (cells[behind(i) + 1]! <= Role.clear && placeOf(i)[0] <= rear + reach),
    );
    const whole = lit.length === body.length;
    if (whole) {
      // So few characters that it would be red all over: it keeps its shape and whoever rides it.
      lit = body.length < 2 ? [] : own.length > 2 ? [own[0]!, own.at(-1)!] : own.slice(-1);
    }
    // Whoever rides it (`@`) stands before the lamps, and so do those at its rear (`o`) and the bags
    // in it (`&`), if there is more of it to light.
    const clear = lit.filter(
      (i) => !isRider(i) && (cells[i * 2 + 1] !== Role.crown || ![38, 111].includes(cells[i * 2]!)),
    );
    for (const i of clear.length ? clear : lit) {
      if (!whole) cells[i * 2] = ends.has(i) ? 35 : 61;
      cells[i * 2 + 1] = Role.brake;
      shines(i, 58);
    }
  } else if (lamps.reverse) {
    if (body.length > 1)
      for (const side of [left, right]) {
        const at = nearest(metal, rear, side);
        [cells[at * 2], cells[at * 2 + 1]] = [42, Role.reverse];
        shines(at, 46);
      }
  } else if (lamps.tails === 1) cells[nearest(metal, rear, 0) * 2 + 1] = Role.tail;
  else if (lamps.tails === 2)
    for (const side of [0, 1]) {
      const at = nearest(metal, rear, side ? right : left) * 2;
      cells[at] = 58;
      cells[at + 1] = Role.tail + side;
    }
  if (lamps.flash && body.length > 1) {
    const [dx, dy] = [Math.round(cos), Math.round(sin)];
    /** Where the character right ahead of one is kept. */
    const ahead = (i: number) => (i + dy * cols + dx) * 2;
    // Those with nothing before them: on one that lies slanting one side is a little further back.
    const first = own
      .filter((i) => cells[ahead(i) + 1]! <= Role.clear && front - placeOf(i)[0] <= 2 * reach)
      .sort((a, b) => placeOf(a)[1] - placeOf(b)[1]);
    if (!first.length) first.push(nearest(metal, front, (left + right) / 2));
    for (const i of new Set([first[0]!, first.at(-1)!])) {
      [cells[i * 2], cells[i * 2 + 1]] = [42, Role.flash];
      const road = ahead(i);
      if (cells[road + 1]! <= Role.clear) [cells[road], cells[road + 1]] = [43, Role.clear];
    }
  }
  // All it touches: whatever its shape, a blinker further off would be a thing of its own.
  const beside = [
    ...new Set(
      body.flatMap((i) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => i + dy * cols + dx))),
    ),
  ].filter((i) => cells[i * 2 + 1]! <= Role.clear);
  const inset = (front - rear) * 0.12;
  for (const side of [-1, 1]) {
    if (!(side < 0 ? lamps.left : lamps.right)) continue;
    if (lamps.ends === 1)
      cells[nearest(body, front, side < 0 ? left : right) * 2 + 1] = Role.signal;
    for (const u of [front - inset, rear + inset].slice(0, lamps.ends)) {
      const at = nearest(beside, u, side < 0 ? left - step : right + step);
      cells[at * 2] = 42;
      cells[at * 2 + 1] = Role.signal;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const near = (at + dy * cols + dx) * 2;
          if (cells[near + 1] === Role.none) [cells[near], cells[near + 1]] = [32, Role.clear];
        }
    }
  }
  return { cols, rows, cells };
}

/** `stamp` of an animal whose eyes shine: `eyes` in place of its head, or of all there is of it. */
export function eyed({ cols, rows, cells: plain }: Stamp, eyes: string): Stamp {
  const cells = plain.slice();
  const body = Array.from({ length: cols * rows }, (_, i) => i * 2).filter(
    (at) => plain[at + 1]! > Role.clear,
  );
  // Its head is in the light, or is all that shows of one curled up small.
  const head =
    body.find((at) => plain[at + 1] === Role.lit) ??
    body.find((at) => plain[at] === 64) ??
    body[0]!;
  [cells[head], cells[head + 1]] = [eyes.charCodeAt(0), Role.eyes];
  return { cols, rows, cells };
}

/** Characters that were worked out one by one, each with its color's letter (`ROLES`) after it. */
export const artCells = (cells: readonly (readonly string[])[]): Stamp =>
  artStamp(cells.map((row) => [row.map(([c]) => c).join(''), row.map((c) => c[1]).join('')]));

const TURNED: Partial<Record<Role, Role>> = { [Role.lit]: Role.shade, [Role.shade]: Role.lit };
/**
 * A drawing by hand; `turn` 1 mirrors it, 2 turns it half round, 3 stands it on its head (which is
 * how what heads up and to the right heads down and to the right), and 4 more takes its rider off, or
 * 12 more off one with a sidecar, which has its colors too.
 */
export function artStamp(drawing: Art, turn = 0): Stamp {
  const cols = Math.max(...drawing.map(([glyphs]) => glyphs.length));
  const leftRight = (turn + 1) & 2,
    upDown = turn & 2;
  return framed(cols, drawing.length, (col, row) => {
    const [glyphs, roles] = drawing[upDown ? drawing.length - 1 - row : row]!;
    const at = leftRight ? cols - 1 - col : col;
    let glyph = glyphs[at] ?? ' ';
    if (leftRight) glyph = LEFT_RIGHT[glyph] ?? glyph;
    if (upDown) glyph = UP_DOWN[glyph] ?? glyph;
    let role = ROLES[roles[at] ?? ' '];
    if (role === undefined) throw new Error(`No role "${roles[at]}"`);
    if (role === Role.clear) glyph = ' ';
    // The light comes from the top left whichever way it heads: what is turned over is lit on its other side.
    if (row * 2 === drawing.length - 1 ? leftRight : upDown) role = TURNED[role] ?? role;
    if (turn > 3) {
      // Without its rider it is its seat, and whole again where their shoulder was over it.
      if (glyph === '@') return [Role.paint, '='];
      if (isShoulder(glyph.charCodeAt(0), role)) {
        const [before, after] = [glyphs[at - 1], glyphs[at + 1]];
        return before === after && before !== '@' && before !== ' ' && before !== undefined
          ? [ROLES[roles[at - 1]!]!, before]
          : undefined;
      }
      const limb = role === Role.accent || role === Role.skin || role === Role.under;
      if (limb && turn < 12) return undefined;
    }
    return [role, glyph];
  });
}
