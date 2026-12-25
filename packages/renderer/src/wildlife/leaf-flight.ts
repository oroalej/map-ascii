/**
 * A dry leaf that the air behind a vehicle takes off the curb (leaf-wakes.ts), seen from above: it is
 * drawn along and flung out to a side, goes round in the eddy there, is carried on by the wind as it
 * turns over and over, and settles. All of it follows from the time since it lifted and its own dice.
 */
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Litter, Meters } from './drift-curbs';
import { mixed } from './net';

export const FLIGHT = {
  /** How long it is in the air, s: the harder it is stirred, the longer. */
  seconds: [1.05, 2.3],
  /** How soon it has the most of its way behind it, of that time: the air behind a vehicle slows down fast. */
  spent: 0.17,
  /** How far it is drawn along with the vehicle, and flung out to either side, m. */
  along: [0.25, 1.25],
  aside: [0.35, 1.5],
  /** How many go to the side of the curb; the others end up on the street. */
  curbward: 0.55,
  /** How far round the eddy takes it, m and at least so many characters, and how often a second. */
  eddy: [0.12, 0.36],
  least: 0.3,
  round: [0.55, 1],
  /** How fast the wind carries it meanwhile, m/s. */
  wind: 0.42,
  /** No leaf goes further than this in all, m. */
  most: 3,
  /** How often it shows another face in a second, as it lifts; it turns ever slower. */
  turns: 6.5,
  /** How soon it is up in the light, and how long before it lies it is down again, s. */
  rises: 0.18,
  /** How long it still lies there, s, in so many steps ever darker, until it is one of all those there. */
  lies: 1.5,
} as const;

/** The faces it shows as it turns over: whole, curled and on edge; the first is how it lies. */
const FACES = [',*~%(', "'&/*)", ';%(*~', ',*)&/'] as const;
/** How much of the sun it throws back with each: a whole one flashes, one on edge hardly. */
const GLEAMS: Readonly<Record<string, number>> = { '%': 1, '&': 1, '*': 1, '~': 0.7 };
/** The light on it up there, and how much of its own color that takes over: most, and least. */
const SUN = { color: 0xffcf70, most: 0.55, least: 0.25 } as const;
/** Tan, gold, brown, pale and rust, as those that lie there (shaders/drawings/drifts.ts). */
const INKS = [0xd68033, 0xf2b252, 0xb36b33, 0xe0b880, 0xc75426] as const;
/** What has turned is that color gone so far to brown. */
const DULL = 0.3;
/** How bright it is as it lies, and what is left of it, step by step, as it goes. */
const LAIN = [0.75, 0.58, 0.42, 0.28, 0.16] as const;

const TAGS = { long: 401, along: 402, aside: 403, side: 404, eddy: 405, round: 406, from: 407, face: 408, ink: 409, turned: 410, way: 411 } as const; // prettier-ignore

export type Leaf = LiveTouch & {
  /** When it lifts, on Life's clock, s. */
  born: number;
  flight: Flight;
};
/** Its own dice, 0-1, one for each tag. */
type Dice = (tag: number) => number;
export type Flight = {
  seconds: number;
  /** Where it comes down, but for the wind, and how that carries it; m east and south, and m/s. */
  lands: Meters;
  wind: Meters;
  eddy: number;
  round: number;
  from: number;
};

/** The way of a leaf: `way` is that of the vehicle, `out` to its curb, `stirred` how hard, 0-1. */
export function flightOf(
  dice: Dice,
  { way, out, lay, stirred }: { way: Meters; out: Meters; lay: Meters; stirred: number },
): Flight {
  const hard = 0.55 + 0.45 * stirred;
  const along = between(FLIGHT.along, dice(TAGS.along)) * hard,
    aside = between(FLIGHT.aside, dice(TAGS.aside)) * hard * (dice(TAGS.side) < FLIGHT.curbward ? 1 : -1); // prettier-ignore
  return {
    seconds: between(FLIGHT.seconds, 0.55 * dice(TAGS.long) + 0.45 * stirred),
    lands: [way[0] * along + out[0] * aside, way[1] * along + out[1] * aside],
    wind: [lay[0] * FLIGHT.wind, lay[1] * FLIGHT.wind],
    eddy: between(FLIGHT.eddy, dice(TAGS.eddy)),
    // Behind a vehicle the air on either side goes round the other way.
    round:
      between(FLIGHT.round, dice(TAGS.round)) *
      (dice(TAGS.way) < 0.85 ? 1 : -1) *
      Math.sign(way[0] * out[1] - way[1] * out[0] || 1),
    from: dice(TAGS.from),
  };
}

/** How far it is from where it lay, m east and south, `t` s after it lifted. */
export function flownAt(flight: Flight, t: number, wide = 0): Meters {
  const { seconds, lands, wind, eddy, round, from } = flight;
  const u = Math.max(0, Math.min(1, t / seconds)),
    past = (at: number) => 1 - (1 + at / FLIGHT.spent) * Math.exp(-at / FLIGHT.spent);
  // It gathers way and loses it again, and stands still at both ends.
  const gone = past(u) / past(1),
    blown = seconds * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI));
  const swings = Math.max(eddy, FLIGHT.least * wide) * Math.sin(Math.PI * u) ** 2,
    turn = 2 * Math.PI * (from + round * u * seconds);
  return [
    lands[0] * gone + wind[0] * blown + swings * Math.cos(turn),
    lands[1] * gone + wind[1] * blown + swings * Math.sin(turn),
  ];
}

/** What it looks like: the faces it shows as it turns over, and its color, that of those that lie there. */
export function leafLook(
  dice: Dice,
  { turned, turning }: Litter,
): { faces: string; color: number } {
  const own = dice(TAGS.ink);
  return {
    faces: FACES[Math.floor(dice(TAGS.face) * FACES.length)]!,
    color:
      turning !== undefined && dice(TAGS.turned) < 0.75 * turned
        ? mixed(turning, INKS[2], DULL)
        : INKS[Math.floor(own * INKS.length)]!,
  };
}
/** Its color now: `up` 0-1 in the light, or as it lies, so many s since it came down (below 0: not yet). */
export function leafLight(color: number, glyph: string, up: number, since: number): number {
  if (since >= 0) {
    const lain = Math.floor((since / FLIGHT.lies) * LAIN.length);
    return mixed(0, color, LAIN[lain] ?? LAIN.at(-1)!);
  }
  const share = Math.max(0, Math.min(1, up));
  const sun = Math.max(SUN.least, SUN.most * (GLEAMS[glyph] ?? 0));
  return mixed(0, mixed(color, SUN.color, share * sun), between([LAIN[0], 1], share));
}

/** One leaf off a curb, which lifts at `born`. */
export function leafOff(
  id: number,
  dice: Dice,
  { at, born, flight }: Pick<Leaf, 'at' | 'born' | 'flight'>,
  litter: Litter,
): Leaf {
  const { faces, color } = leafLook(dice, litter);
  const { seconds } = flight;
  // Counted from the last on, so that it comes to lie as it should without one face more.
  const turns = Math.round(seconds * FLIGHT.turns * 0.65);
  return {
    id,
    at,
    born,
    flight,
    age: 0,
    seconds: Infinity,
    layer: 'ground',
    under: true,
    glides: true,
    draw({ age, wide, tall, mark }: Pen) {
      const u = Math.min(1, age / seconds),
        left = Math.ceil(turns * (1 - u * (1.6 - 0.6 * u))) - 1;
      const glyph = faces[Math.max(0, left) % faces.length]!;
      // Up in the light, and down again.
      const up = Math.min(age / FLIGHT.rises, (seconds - age) / FLIGHT.rises);
      const [east, south] = flownAt(flight, age, wide);
      mark(glyph, east / wide, south / tall, leafLight(color, glyph, up, age - seconds));
    },
  };
}
