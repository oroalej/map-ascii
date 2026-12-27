/**
 * A click on a crown shakes the tree under it (shaders/drawings/trees.ts `u_shaken`): leaves flutter
 * off it, at times the birds that sat in it fly out, and once in a while a fruit comes down. After the
 * rain it comes down as a short shower first, and in the dry months one by a dirt road lets go of its dust.
 */
import { cellHash } from '../glyphs/select';
import { DUST_INKS } from '../life/dust';
import { eachOfRing, RINGS } from '../life/rings';
import type { TouchedGround } from './ground';
import { between, characterMeters, easeOut, faded } from './ink';
import type { Pen, React, TouchScene } from './touches';

/** How long it swings, s, and how often a second. */
export const SHAKE = { seconds: 1.4, swings: 2.8 } as const;
/** How far round the click its crown is looked for, m, and in what steps. */
const CROWN = { most: 6, step: 0.4 } as const;
/**
 * Leaves of a crown that is `full` characters from its middle to its rim, and `left` of them the next
 * time; how long after the click they come off and how long they fall, s; how far a wind of strength
 * 1 takes them, m; and how long each of the two dimmer steps of one that lies there takes, s.
 */
const LEAVES = {
  count: [10, 18],
  full: 5,
  left: 0.55,
  after: 0.5,
  falls: [1.2, 2.3],
  drift: 1.6,
  rests: 0.45,
  greens: [0xcdf25c, 0xffd64d, 0x9ee04a, 0xe8f07a, 0xf2994d],
  /**
   * How much of what falls off a tree in full flower is petals. In a city that names no kinds of tree:
   * the clicks that also take petals off, and how many of what falls then are.
   */
  blaze: 0.85,
  petals: [0.25, 0.6],
} as const;
/** The flowers of a tree of no kind, by its hash as they are drawn (shaders/drawings/trees.ts `petals`). */
const [RED, YELLOW, PINK, VIOLET] = [0xff5733, 0xffd140, 0xff6bb8, 0xcc99ff];
const PETALS = [RED, RED, RED, YELLOW, YELLOW, PINK, PINK, VIOLET];

/** What a tree has to lose: petals, leaves that have turned and new ones, and how much of what falls each is. */
type Loose = {
  petals: number;
  petal: number;
  turned: number;
  turning: number;
  fresh: number;
  young: number;
};
function looseOf({ tree, chance }: TouchScene): Loose {
  const { kind, now, named, bamboo, seed } = tree ?? { seed: 0, named: false };
  const wild = !named && !bamboo && chance(2) < LEAVES.petals[0];
  return {
    petals: wild ? LEAVES.petals[1] : kind?.flowers === undefined ? 0 : LEAVES.blaze * now!.flowers,
    petal: kind?.flowers ?? PETALS[(cellHash(seed, 5) >>> 9) & 7]!,
    turned: kind?.turning === undefined ? 0 : now!.turning,
    turning: kind?.turning ?? 0,
    fresh: kind ? Math.max(0, now!.leaves - now!.lately) : 0,
    young: kind?.young ?? 0,
  };
}
/** Every way a leaf turns as it falls, one after the other; the last is how it lies. */
const TURNS = ["'~,~,", "\"'~',", '*~"~,'] as const;
const PETAL_TURNS = "*'+'.";
/** The trees with birds in them, how many, how long they are seen, s, and how fast they get away. */
export const BIRDS = { share: 0.4, count: [2, 4], seconds: 2.5, speed: 3.5, faster: 2.8 } as const;
/** The trees that drop one; its fall, its bounce, how it rolls and how it lies, s. */
const FRUIT = {
  share: 0.1,
  after: 0.3,
  falls: 0.45,
  bounces: 0.35,
  rolls: 0.9,
  lies: 1.6,
  colors: [0xffb03a, 0xff6a3c, 0xb8e04a],
} as const;

/**
 * The drops that a wet crown lets go of when it is shaken, next to its leaves, and of those `left` the
 * next time; how long after the click they come, and how long they fall and splash, s.
 */
const DROPS = {
  count: 26,
  left: 0.4,
  after: 0.6,
  falls: 0.35,
  splash: 0.55,
  color: 0xc9e6ff,
} as const;

/** At once as far as it goes, and then back and forth less and less. */
export const swing = (age: number) =>
  Math.cos(2 * Math.PI * SHAKE.swings * age) * Math.max(0, 1 - age / SHAKE.seconds) ** 1.5;

const one = <T>(of: readonly T[], share: number) => of[Math.floor(share * of.length)]!;

/** The middle of the crown round the click, m from it, and how far it reaches: looked up eight ways. */
export function crownOf({ kindAt }: TouchedGround) {
  const ends = Array.from({ length: 8 }, (_, i) => {
    const [x, y] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)];
    let far = 0;
    while (far < CROWN.most && kindAt(x * (far + CROWN.step), y * (far + CROWN.step)) === 'crown')
      far += CROWN.step;
    return [x * far, y * far] as const;
  });
  const east = ends.reduce((sum, [x]) => sum + x, 0) / 8,
    south = ends.reduce((sum, [, y]) => sum + y, 0) / 8;
  const radius = ends.reduce((sum, [x, y]) => sum + Math.hypot(x - east, y - south), 0) / 8;
  return { east, south, radius: Math.max(CROWN.step, radius) };
}
export type Crown = ReturnType<typeof crownOf>;
/** One thing that comes out of it, and until when, s. */
export type Part = { until: number; draw: (pen: Pen) => void };

/** One leaf, which comes down over the lower rim: `side` 0-1 is where, from the right to the left. */
export function leaf(
  { east, south, radius }: Crown,
  { wind }: Pick<TouchScene, 'wind'>,
  wide: number,
  side: number,
  { petals, petal, turned, turning, fresh, young }: Loose,
  dice: (k: number) => number,
): Part {
  const turn = Math.PI * (1.25 * side - 0.125);
  const lands = Math.max(radius, wide) * (1 + 0.45 * dice(0)) + wide;
  const blown = LEAVES.drift * (wind?.strength ?? 0) * (0.4 + dice(1));
  const [toX, toY] = [
    Math.cos(turn) * lands + blown * (wind?.dir[0] ?? 0),
    Math.sin(turn) * lands + blown * (wind?.dir[1] ?? 0),
  ];
  const [fromX, fromY] = [
    radius * (0.55 * Math.cos(turn) + 0.5 * (dice(2) - 0.5)),
    radius * (0.55 * Math.sin(turn) - 0.75 * dice(3)),
  ];
  const [after, falls] = [LEAVES.after * dice(4) ** 1.5, between(LEAVES.falls, dice(5))];
  const flower = dice(6) < petals;
  const turns = flower ? PETAL_TURNS : one(TURNS, dice(7));
  const color = flower
    ? petal
    : dice(10) < turned
      ? turning
      : dice(11) < fresh
        ? young
        : one(LEAVES.greens, dice(6));
  return {
    until: after + falls + 2 * LEAVES.rests,
    draw({ age, wide, tall, mark }) {
      const t = Math.min(1, (age - after) / falls),
        lain = age - after - falls;
      if (t < 0 || lain >= 2 * LEAVES.rests) return;
      // From side to side, less as it nears the ground.
      const sway = Math.sin(age * 5 + 7 * dice(8)) * Math.max(0.35, 1.1 * wide) * (1 - t * t);
      const glyph = t < 1 ? turns[Math.floor(age * 6 + 4 * dice(9)) & 3]! : turns[4]!;
      mark(
        glyph,
        (east + fromX + (toX - fromX) * easeOut(t, 1.3) + sway) / wide,
        (south + fromY + (toY - fromY) * t) / tall,
        faded(color, lain < 0 ? 0 : lain < LEAVES.rests ? 1 : 2),
      );
    },
  };
}

/** One bird, that bursts out `turn` way and bends off a little. */
export function flushed(
  { east, south, radius }: Crown,
  turn: number,
  dice: (k: number) => number,
): Part {
  const [after, bend] = [0.05 + 0.25 * dice(0), 0.5 * (dice(1) - 0.5)];
  return {
    until: after + BIRDS.seconds,
    draw({ age, wide, tall, bird }) {
      const t = age - after;
      if (t < 0 || t >= BIRDS.seconds) return;
      const far = 0.4 * radius + BIRDS.speed * t + BIRDS.faster * t * t;
      const [way, heads] = [turn + 0.5 * bend * t, turn + bend * t];
      bird(
        (east + far * Math.cos(way)) / wide,
        (south + far * Math.sin(way)) / tall,
        [Math.cos(heads), Math.sin(heads)],
        Math.floor((age + dice(2)) * 12),
      );
    },
  };
}

/** A fruit: it falls, bounces once and rolls until it lies still. */
function fruit({ east, south, radius }: Crown, dice: (k: number) => number): Part {
  const color = one(FRUIT.colors, dice(0));
  const [side, x] = [dice(1) < 0.5 ? -1 : 1, 0.8 * (dice(1) - 0.5) * radius];
  const { after, falls, bounces, rolls, lies } = FRUIT;
  return {
    until: after + falls + bounces + rolls + lies,
    draw({ age, wide, tall, mark }) {
      const t = age - after;
      if (t < 0) return;
      const [down, up, on] = [t / falls, (t - falls) / bounces, (t - falls - bounces) / rolls];
      const lain = (t - falls - bounces - rolls) / lies;
      if (lain >= 1) return;
      const ground = radius + 1.2 * tall;
      const high = up <= 0 || up >= 1 ? 0 : 4 * up * (1 - up) * Math.max(0.6, 1.3 * tall);
      const along = Math.max(0.6, 2 * wide) * Math.min(1, Math.max(0, up));
      const rolled = Math.max(1, 4 * wide) * easeOut(on);
      mark(
        'o',
        (east + x + side * (along + rolled)) / wide,
        (south + 0.2 * radius + (ground - 0.2 * radius) * Math.min(1, down) ** 2 - high) / tall,
        faded(color, lain < 0.5 ? 0 : lain < 0.75 ? 1 : 2),
      );
    },
  };
}

/** What a dusty one lets go of: how many grains, when the last does, how long each hangs, s, and how far it gets, m. */
const PUFF = { grains: 16, least: 0.12, after: 0.35, seconds: [1.1, 2.2], far: [0.5, 1.8], blown: 0.7, looks: ["%o*:'", '&*:.', "o*+:'"], light: [1, 0.42] } as const; // prettier-ignore

/** One grain of its dust: off the crown to its own side, on with the wind, and ever thinner. */
function dustGrain(
  { east, south, radius }: Crown,
  { wind }: TouchScene,
  turn: number,
  dice: (k: number) => number,
): Part {
  // prettier-ignore
  const [after, hangs] = [PUFF.after * dice(0), between(PUFF.seconds, dice(1))];
  const [from, far] = [radius * (0.55 + 0.5 * dice(2)), between(PUFF.far, dice(3))];
  const blown = PUFF.blown * (wind?.strength ?? 0);
  const [look, ink] = [one(PUFF.looks, dice(4)), one(DUST_INKS, dice(5))];
  return {
    until: after + hangs,
    draw({ age, wide, tall, mark }) {
      const t = (age - after) / hangs;
      if (t < 0 || t >= 1) return;
      const out = from + far * easeOut(t);
      const on = blown * hangs * t * t;
      mark(
        look[Math.floor(t * look.length)]!,
        (east + out * Math.cos(turn) + on * (wind?.dir[0] ?? 0)) / wide,
        (south + out * Math.sin(turn) + on * (wind?.dir[1] ?? 0)) / tall,
        // Never darker than the crown behind it, where it would look like a hole.
        thinned(ink, between(PUFF.light, Math.max(t, 1 - 10 * t))),
      );
    },
  };
}
const thinned = (ink: number, share: number) =>
  [16, 8, 0].reduce((out, shift) => out * 256 + Math.round(((ink >> shift) & 255) * share), 0);
/** A drop that comes down anywhere from under the crown to a little past its rim, and splashes. */
function drop({ east, south, radius }: Crown, turn: number, dice: (k: number) => number): Part {
  const after = DROPS.after * dice(0) ** 1.5;
  const far = radius * (0.75 + 0.7 * dice(1));
  const [x, y] = [east + far * Math.cos(turn), south + far * Math.sin(turn)];
  return {
    until: after + DROPS.falls + DROPS.splash,
    draw({ age, wide, tall, mark }) {
      const [t, open] = [age - after, age - after - DROPS.falls];
      if (t < 0 || open >= DROPS.splash) return;
      const [col, row] = [Math.round(x / wide), Math.round(y / tall)];
      if (open < 0) mark(t < DROPS.falls / 2 ? "'" : '.', col, row, DROPS.color);
      else
        eachOfRing(open * RINGS.drop, (part, dx, dy) => {
          if (part !== ' ') mark(part, col + dx, row + dy, faded(DROPS.color, open < 0.35 ? 0 : 1));
        });
    },
  };
}

/**
 * What comes out of the crown: with each click fewer leaves, until a bough of it gives way, and birds
 * only the first time.
 */
function falling(ground: TouchedGround, scene: TouchScene): Part[] {
  const { again, chance } = scene;
  const crown = crownOf(ground);
  const [wide] = characterMeters(ground, scene);
  const diceOf = (of: number) => (k: number) => chance(100 * of + k);
  const fewer = LEAVES.left ** (scene.creaks ? 0 : again);
  const most = between(LEAVES.count, chance(1)) * fewer;
  // Fewer off a tree that has dropped most of its leaves, unless it is in flower.
  const { leaves = 1, flowers = 0 } = scene.tree?.now ?? {};
  const room = Math.min(1, crown.radius / wide / LEAVES.full);
  const has = Math.max(0.3, leaves, flowers) * room;
  const count = Math.max(2, Math.round(most * has));
  const loose = looseOf(scene);
  const parts = Array.from({ length: count }, (_, i) =>
    leaf(crown, scene, wide, (i + chance(50 + i)) / count, loose, diceOf(i + 1)),
  );
  // As many as there is room for round it.
  const drops = Math.round(DROPS.count * (scene.drips ?? 0) * room * DROPS.left ** again);
  for (let i = 0; i < drops; i++) {
    const dice = diceOf(60 + i);
    parts.push(drop(crown, ((i + dice(2)) / drops) * 2 * Math.PI, dice));
  }
  if (chance(3) < FRUIT.share && !scene.tree?.bamboo) parts.push(fruit(crown, diceOf(40)));
  const dust = (scene.dust ?? 0) * (scene.tree?.dusty ?? 0) * LEAVES.left ** again;
  const grains = dust < PUFF.least ? 0 : Math.round(PUFF.grains * dust);
  for (let i = 0; i < grains; i++)
    parts.push(dustGrain(crown, scene, ((i + chance(400 + i)) * 2 * Math.PI) / grains, diceOf(90 + i))); // prettier-ignore
  if (!again && chance(4) < BIRDS.share) {
    const birds = Math.round(between(BIRDS.count, chance(5)));
    for (let i = 0; i < birds; i++) {
      const dice = diceOf(41 + i);
      const turn = ((i + chance(6) + 0.5 * dice(3)) * 2 * Math.PI) / birds;
      parts.push(flushed(crown, turn, dice));
    }
  }
  return parts;
}

export const shakeTree: React = (ground, scene) => {
  const parts = falling(ground, scene);
  const { leaves = 1, flowers = 0 } = scene.tree?.now ?? {};
  const first = scene.chance(7) < 0.5 ? -1 : 1;
  return {
    touches: [
      // By itself, since the trees are drawn more often for as long as one shakes (atlas/draw-life.ts).
      {
        at: ground.at,
        seconds: SHAKE.seconds,
        layer: 'over',
        shake: (age) => first * swing(age),
        // A mapped wood's trees have no records: about as high as they are drawn.
        crown: scene.tree?.stands ?? { at: ground.at, radius: crownOf(ground).radius, high: 10 },
      },
      {
        at: ground.at,
        seconds: Math.max(...parts.map(({ until }) => until)),
        layer: 'over',
        draw(pen) {
          for (const part of parts) part.draw(pen);
        },
      },
    ],
    reply: {
      kind: 'crown',
      leaves: Math.max(leaves, flowers),
      ...(scene.drips && { drips: scene.drips }),
      ...(scene.creaks && { creaks: true as const }),
    },
  };
};
