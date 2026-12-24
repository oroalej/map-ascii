/**
 * What a rolling gust carries along (touch/gust.ts): leaves from the crowns it goes through, grass,
 * straw, dust, paper and drops of water, each from where it is on the ground; and now and then a loose
 * kite that was lying on a lawn.
 */
import { KITE_FORMS } from '../drawings/kites';
import { strawAround } from '../life/patches';
import { print } from './art';
import { readPatch, type GroundFrame, type Patch } from './ground';
import { frontAt, middleOf, placeOn, reachedAt, ROLL, type Roll } from './gust';
import { between, characterMeters, easeOut, faded } from './ink';
import type { Pen, Touch, TouchScene } from './touches';

/** How each kind tumbles, the last character as it lies; the colors it comes in. */
const LITTER = {
  leaf: { turns: "~*',", colors: [0xccf25c, 0xffd64d, 0xf2994d] },
  blade: { turns: `'",`, colors: [0x9fd858] },
  straw: { turns: '/~-', colors: [0xe0c46a] },
  dust: { turns: ":'.", colors: [0xb0a48c] },
  paper: { turns: '/|=', colors: [0xe8e8e0] },
  drop: { turns: "'.", colors: [0xa9c0d4] },
} as const;
type Litter = keyof typeof LITTER;

/**
 * How many things fly at most; for how long, s, and how far, as shares of the gust's whole way; how far
 * they weave, characters; how long they lie there after, s. A drop is soon down again.
 */
const FLIES = {
  count: 40,
  seconds: [1, 2.2],
  far: [0.1, 0.32],
  weave: [0.5, 2],
  lies: 0.6,
  drop: 0.4,
  /** How much of what flies up from a street is a scrap of paper. */
  paper: 0.13,
} as const;

const KITE = {
  key: 'kite',
  /** At least so much of the way has to be lawn, and this often there is one. */
  lawn: 0.25,
  chance: 0.6,
  /** From how many m a character it would be no more than a dot, and from what dusk on nobody flies one. */
  far: 1.6,
  night: 0.4,
  /** How long it is seen after the gust is over, s; how high it hangs, characters. */
  after: 2.3,
  high: 4,
  colors: [0xff5a5a, 0xffd23f, 0x4fc3ff, 0xff8ad8],
  tail: "~~''.",
} as const;
/** What it looks like as it comes up: a speck, folded, and open. */
const KITES = [['.'], ...[3, 2].map((size) => KITE_FORMS.diamond.sizes[size]![0]!.map(([row]) => row))]; // prettier-ignore

export type GustScene = Pick<TouchScene, 'zoom' | 'night' | 'past' | 'chance' | 'straw'> & {
  dry: boolean;
  /** One is in the air already. */
  kite: boolean;
};

/** A long drag is a long way: at most so many samples from its middle. */
const SAMPLES = 320;
/** Reads the ground along the way of `roll`, as wide as it blows. */
export function readWay(
  reads: Parameters<typeof readPatch>[0],
  roll: Roll,
  frame: GroundFrame,
  done: (patch: Patch | undefined) => void,
) {
  const [across, down] = placeOn(roll, roll.length / 2).map((m) => Math.abs(m) + roll.radiusM);
  readPatch(reads, middleOf(roll), frame, [across!, down!], done, SAMPLES);
}

const one = <T>(of: readonly T[], share: number) => of[Math.floor(share * of.length)]!;

/** What the wind takes from a place, if anything: roofs keep what is on them. */
function litterAt(
  patch: Patch,
  place: readonly [number, number],
  paper: boolean,
  straw: GustScene['straw'],
) {
  const cls = patch.classAt(...place);
  switch (patch.kindAt(...place)) {
    case 'building':
      return;
    case 'crown':
      return 'leaf';
    case 'water':
      return 'drop';
    case 'grass':
      return cls === 'farmland' || (straw && strawAround(straw, ...place, cls) > 0.5)
        ? 'straw'
        : 'blade';
    default:
      return paper ? 'paper' : 'dust';
  }
}

/** One thing lies `along` the way and `aside` of it, and goes when the front gets there. */
function litter(
  roll: Roll,
  kind: Litter,
  along: number,
  aside: number,
  dice: (k: number) => number,
) {
  const { turns, colors } = LITTER[kind];
  const [after, color] = [reachedAt(roll, along), one(colors, dice(0))];
  const seconds = kind === 'drop' ? FLIES.drop : between(FLIES.seconds, dice(1));
  const far = (kind === 'drop' ? 0.2 : 1) * between(FLIES.far, dice(2)) * roll.length;
  const weave = between(FLIES.weave, dice(3)) * (dice(4) < 0.5 ? -1 : 1);
  const until = after + seconds + (kind === 'drop' ? 0 : FLIES.lies);
  return ({ age, wide, tall, mark }: Pen) => {
    if (age < after || age >= until) return;
    const flown = Math.min(age - after, seconds),
      lies = flown === seconds;
    const [east, south] = placeOn(
      roll,
      along - roll.length / 2 + far * easeOut(flown / seconds),
      aside + Math.sin(flown * 3 + 6 * dice(5)) * weave * wide * Math.min(1, flown * 2),
    );
    const turn = lies ? -1 : Math.floor(age * 6 + 4 * dice(6)) % turns.length;
    mark(turns.at(turn)!, east / wide, south / tall, faded(color, +lies));
  };
}

/** A kite off the lawn `along` the way: it rides the front, hangs there a while, and sinks. */
function kite(roll: Roll, along: number, aside: number, color: number): Touch {
  const [after, seconds] = [reachedAt(roll, along), ROLL.seconds + KITE.after];
  /** Where it is at an age, characters from the middle of the way, and how high, 0-1. */
  const placeAt = (age: number, wide: number, tall: number) => {
    const high = Math.min(1, (age - after) / 0.7, (seconds - age) / 1.1);
    const [east, south] = placeOn(
      roll,
      Math.max(along, frontAt(roll, age) - 0.5 * roll.radiusM) - roll.length / 2,
      aside + Math.sin((age - after) * 2.4) * 3 * wide * high,
    );
    return [east / wide, south / tall - KITE.high * high, high] as const;
  };
  return {
    at: middleOf(roll),
    seconds,
    layer: 'over',
    key: KITE.key,
    draw(pen) {
      const { age, wide, tall, mark } = pen;
      if (age < after) return;
      const [x, y, high] = placeAt(age, wide, tall);
      const open = high < 0.25 ? 0 : high < 0.6 ? 1 : 2;
      // Its tail is where it has just been, and hangs from it when it stands still.
      for (let k = 0; k < open * 2.5; k++) {
        const then = age - 0.12 * (k + 1);
        if (then < after) break;
        const [tx, ty] = placeAt(then, wide, tall);
        mark(KITE.tail[k]!, tx, ty + 1 + 0.6 * k, faded(color, 1));
      }
      print(pen, KITES[open]!, color, { across: x, down: y });
    },
  };
}

/**
 * What `roll` picks up from the ground round the middle of its way, and how much of that is trees and
 * how much lawn or field, 0-1.
 */
export function carried(
  roll: Roll,
  patch: Patch | undefined,
  { zoom, night, past, dry, kite: aloft, straw, chance }: GustScene,
) {
  const flying: ReturnType<typeof litter>[] = [];
  const lawns: (readonly [number, number])[] = [];
  let [read, trees] = [0, 0];
  for (let i = 0; i < FLIES.count; i++) {
    const dice = (k: number) => chance(10 * (i + 1) + k);
    const along = ((i + dice(7)) / FLIES.count) * roll.length;
    const aside = (2 * dice(8) - 1) * roll.radiusM;
    const place = placeOn(roll, along - roll.length / 2, aside);
    if (!patch?.readAt(...place)) continue;
    read++;
    const kind = litterAt(patch, place, !past && dice(9) < FLIES.paper, straw);
    if (kind === 'leaf') trees++;
    if (kind === 'blade' || kind === 'straw') lawns.push([along, aside]);
    if (kind) flying.push(litter(roll, kind, along, aside, dice));
  }
  const at = middleOf(roll);
  const touches: Touch[] = flying.length
    ? [
        {
          at,
          seconds: ROLL.seconds + FLIES.seconds[1] + FLIES.lies,
          layer: 'over',
          draw: (pen) => flying.forEach((draw) => draw(pen)),
        },
      ]
    : [];
  const blades = lawns.length / Math.max(1, read);
  const [wide] = characterMeters({ at }, { zoom });
  if (
    !aloft &&
    dry &&
    night < KITE.night &&
    wide < KITE.far &&
    blades >= KITE.lawn &&
    chance(0) < KITE.chance
  )
    // From one of the first, so it goes a long way.
    touches.push(kite(roll, ...one(lawns.slice(0, 5), chance(1)), one(KITE.colors, chance(2))));
  return { touches, trees: trees / Math.max(1, read), blades };
}
