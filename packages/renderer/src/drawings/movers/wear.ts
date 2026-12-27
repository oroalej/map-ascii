/**
 * What people look like, wear and do with their hands while they wait.
 */
import { sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import { isPeddlerCart, Paint } from '../../life/vehicles';
import { DRIPS } from '../soaked-drips';
import { type Art, FACINGS, type Figure, layered, sizesOf, type Worn } from '../stamps';
import { ownOf } from './known';
import { mixed } from './looks';
import type { Pen } from './pen';

/** Hair: black, reddish and brown, much lighter than it is, or their head would be the darkest of them. */
export const HAIRS = [0x947268, 0x947268, 0xb08368, 0xc27259, 0xdb9d68];

export const GRAY = 0xb8bcc4;

export const STRAW = 0xf0c040;

/** Caps and headscarves. */
export const CAPS = [Paint.red, Paint.blue, Paint.green, Paint.orange, Paint.pink];

/** Trousers and skirts: denim, khaki, gray, brown, wine, green. */
export const LEGS = [0x86a8dc, 0x86a8dc, 0xd6bf94, 0xaab0ba, 0xb08a68, 0xd08a94, 0x9dbb8e];

/** What people wear or hold: a bit each, laid over them in this order. */
export const WORN = {
  hat: 1,
  backpack: 2,
  bag: 4,
  cane: 8,
  phone: 16,
  candle: 32,
  'pole-buckets': 64,
  basket: 128,
  'head-tray': 256,
  'chest-tray': 512,
  cup: 1024,
  cone: 2048,
  stick: 4096,
  /** A vendor's, set down. */
  buckets: 8192,
  egg: 16384,
  sack: 32768,
  /** Round a firefighter's coat. */
  bands: 65536,
} as const satisfies Record<Worn, number>;

/** What can still be told from further away. */
export const TELLING = ~(WORN.candle - 1);

/** What someone has in their hands, or has just set down before them: a vendor on foot, a lamp. */
export const handOf = ({
  holds,
  torch,
  wand,
  peddler,
  bag,
  bags,
}: VisibleAgent): Worn | undefined =>
  peddler?.stand?.ready && peddler.prop === 'pole-buckets'
    ? 'buckets'
    : peddler?.lamp && !isPeddlerCart(peddler.prop)
      ? 'candle'
      : bag || bags
        ? 'sack'
        : (holds ?? (torch && !wand ? 'phone' : undefined));

/**
 * `drawing` with what is `worn` over it, and what they have that is their own, for one of the `SIZES`
 * and `FACINGS`.
 */
export const dressed = (
  drawing: Art,
  worn: number,
  size: number,
  facing: number,
  step: number,
  own: readonly Figure[] = [],
) =>
  layered([
    drawing,
    ...[...(Object.keys(WORN) as Worn[]).filter((name) => worn & WORN[name]), ...own].flatMap(
      (name) => {
        const over = sizesOf(name)[size];
        if (!over) return [];
        const steps = over.length < FACINGS ? over.length : over.length / FACINGS;
        return [over[(over.length < FACINGS ? 0 : facing * steps) + (step % steps)]!];
      },
    ),
  ]);

/**
 * What whoever stays where they are does, as steps of `idle` (figures/people.ts): rests (0), looks
 * left (1) and right (2), scratches (3), claps (4), cheers (5), talks with their hands (6, 7), hails
 * (8), holds something (10). As often as it is listed.
 */
export const IDLE = {
  alone: [0, 0, 0, 0, 0, 1, 1, 2, 2, 3],
  attentive: [0, 0, 1, 2, 6, 7],
  gesture: [6, 7, 6, 7, 10, 0],
  hail: [8],
  /** Of `seated`: rests (0), swings a foot (1), eats (2), fans (3). */
  seated: [0, 0, 0, 1, 1, 2, 3],
};

/** Which of them has a hand to their head. */
export const HOLDS_ON = 3;

/** And in which they reach out with both arms, one and then the other, and how often a second. */
export const HAULS = [4, 5] as const,
  HAUL_RATE = 3;

/**
 * A hat on the wind: how far ahead of whoever runs after it it gets, m and at least so many
 * characters, how many times it hops on its way, and how high, characters.
 */
export const HAT = { farM: 3, far: 2.5, hops: 3, high: 1 } as const;

/** What a step goes back and forth with: hands that clap, wave or fan. */
const THERE: Partial<Record<number, number>> = { 4: 10, 8: 9 };

const SEATED_THERE: typeof THERE = { 1: 0, 2: 0, 3: 4 };

/** How long someone has to stand still before they are waiting, not walking, s. */
export const WAITS = 0.7;

/**
 * For how many beats somebody waves one way: up to so often with `both` arms, from then on with one,
 * and from `holds` on they hold both up.
 */
export const WAVES = { beats: 5, both: 0.6, holds: 0.88 };

/** The same by a child, whose head is smaller and whose hands are too small to be seen. */
const childish = (name: 'wave' | 'wave-one'): Figure => ({
  key: `child-${name}`,
  sizes: [1, 1, 2, 3, 4].map((size) =>
    sizesOf(name)[size]!.map((art) =>
      art.map(([text, roles]) => [
        [...text].map((c, i) => (roles[i] === 's' ? ' ' : c === '@' ? 'o' : c)).join(''),
        roles.replaceAll('s', ' '),
      ]),
    ),
  ),
});

export const CHILD_WAVES = [childish('wave'), childish('wave-one')] as const;

/** Which step `who` is on: another one every few seconds, each in their own time. */
export function actOf(who: number, time: number, among: readonly number[]): number {
  if (!time) return among[0]!;
  const pace = among === IDLE.gesture ? 0.7 : 1.8 + 1.6 * ownOf(who, 6);
  const turn = Math.floor(time / pace + 97 * ownOf(who, 7));
  const step = among[Math.floor(sample(who, turn, 12) * among.length)]!;
  const back = Math.floor(time / 0.45 + 2 * ownOf(who, 7)) & 1;
  return back ? ((among === IDLE.seated ? SEATED_THERE : THERE)[step] ?? step) : step;
}

export const damp = (pen: Pen, color: number) =>
  pen.soaked ? mixed(color, DRIPS.wet, DRIPS.dark * Math.min(1, 2 * pen.soaked)) : color;
