/**
 * Smoke and steam.
 */
import { CellBit } from '../../life/config';
import { sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import { Flag } from '../../shaders/drawings/agents';
import { GLIDES } from '../glide';
import { type Art, artStamp } from '../stamps';
import { face, pxOf } from './facing';
import { frames, idOf, ownOf, type Stack, trails } from './known';
import { add } from './list';
import { mixed } from './looks';
import type { Pen } from './pen';
import { mark } from './stamp';

/** How high up smoke and steam begin, m, and how much higher they get. */
const HIGH = { stack: 4, fire: 1, pipe: 0.4, goods: 1, rises: 1.5 } as const;

/** Smoke, from fresh to thin: it swells as it goes, a thick puff up close to as much as a car is wide. */
const SMOKE: readonly Art[] = [
  [['o', 'p']],
  [['oO', 'lp']],
  [
    [' oO ', ' lp '],
    ["'Oo.", 'dppd'],
  ],
  [
    [' .-. ', ' llp '],
    ['(  o)', 'l  pd'],
    [" '-' ", ' pdd '],
  ],
  [
    [' . : ', ' l p '],
    [':   .', 'p   d'],
    ["  '  ", '  d  '],
  ],
];

/** The same from further away, and a thin puff: never an `o`, which there is somebody walking. */
const CLOUD: readonly Art[] = [
  [['~', 'p']],
  [['(~)', 'plp']],
  [['(~)', 'plp']],
  [["~ '", 'p p']],
  [['.', 'd']],
];

const WISP: readonly Art[] = [[['.', 'p']], [['~', 'p']], ...CLOUD.slice(2)];

/** That of a train which is itself only a few characters wide. */
const HAZE: readonly Art[] = [[['~', 'p']], [['~', 'p']], [["'", 'p']], [['.', 'd']]];

/**
 * A locomotive's smoke: how many puffs, for how long, s, where along its hood they leave, m, how
 * fast a wind of strength 1 carries them, m/s, how far apart they end up, m, and how often it is
 * noted where it is, s.
 */
const PLUME = { puffs: 16, life: 5, stack: 0.7, drift: 1.6, spread: 5, every: 0.15 };

/** What each of `PUFF_KINDS` looks like when fresh, and just before it is gone. */
export const SMOKES = [
  [0x9a938c, 0x55524e],
  [0x9db4e0, 0x4f5d7c],
  [0xb4b8bc, 0x5c6066],
  [0xd9ccb2, 0x756b5a],
] as const;

/**
 * What steams from a vendor's goods: how many wisps at a time, and while they serve; for how long, s;
 * how many characters they get in still air, and how many more in a wind of strength 1 or above.
 */
const STEAM = {
  wisps: [3, 5],
  life: 2.6,
  drift: [3, 6],
  marks: ["'", '~', '~', ',', '.'],
  colors: [0xe9eef2, 0x4c5258],
  /** Where the goods are, in characters to the vendor's right, and ahead once they are set down. */
  from: [[4, 3], [3, 2], [2, 2]], // prettier-ignore
} as const;

/**
 * A puff of smoke, `age` 0-1 of the way from its `fresh` color to its `thin` one. That of a `train`
 * is over everyone, but where little would be left of the train then.
 */
export function smoke(
  pen: Pen,
  x: number,
  y: number,
  age: number,
  fresh: number,
  thin: number,
  thick: boolean,
  train = false,
) {
  const { size } = pen;
  const [name, puff] = !thick
    ? (['wisp', WISP] as const)
    : size < 2
      ? (['smoke', SMOKE] as const)
      : train && size > 2
        ? (['haze', HAZE] as const)
        : (['cloud', CLOUD] as const);
  const stage = Math.min(puff.length - 1, Math.max(0, Math.floor(age * puff.length)));
  const paint = mixed(fresh, thin, age);
  pen.flags = Flag.bare | (train && size < 3 ? CellBit.bird : CellBit.vehicle | CellBit.person);
  pen.body = pen.standing = pen.followed = false;
  pen.glides = pen.gliding && GLIDES.vehicles;
  pen.anchor = undefined;
  // It rises.
  pen.base = (train ? HIGH.stack : thick ? HIGH.fire : HIGH.pipe) + HIGH.rises * age;
  add(pen, `${name}${stage}`, () => artStamp(puff[stage]!), x, y, paint, paint, paint);
  pen.base = 0;
}

/** The smoke a locomotive leaves over its train: it stays where that was, but for what the wind does. */
export function plume(pen: Pen, agent: VisibleAgent) {
  const { time } = pen;
  const { lng, lat, ahead = [lng, lat], speed = 0 } = agent;
  face(pen, agent);
  const { dir, strength } = pen.frame.weather.wind ?? { dir: [0, 0], strength: 0 };
  const id = idOf(agent),
    own = ownOf(id, 24);
  const [east, north] = [ahead[0] - lng, ahead[1] - lat];
  const now: Stack = [time, lng - east * PLUME.stack, lat - north * PLUME.stack];
  let trail = id === undefined ? undefined : trails.get(id);
  if (!trail || (trail.stacks.at(-1)?.[0] ?? 0) > time) trail = { stacks: [], frame: frames };
  trail.frame = frames;
  if (id !== undefined) trails.set(id, trail);
  const { stacks } = trail;
  while (stacks.length && stacks[0]![0] < time - PLUME.life - 1) stacks.shift();
  /** Where its stack was at a time; from before it was first seen, straight behind it. */
  const stackAt = (then: number) => {
    let next = now;
    for (let i = stacks.length - 1; i >= 0; i--) {
      const one = stacks[i]!;
      if (one[0] <= then) {
        const share = (then - one[0]) / (next[0] - one[0] || 1);
        return pxOf(pen, one[1] + (next[1] - one[1]) * share, one[2] + (next[2] - one[2]) * share);
      }
      next = one;
    }
    const far = (next[0] - then) * speed;
    return pxOf(pen, next[1] - east * far, next[2] - north * far);
  };
  for (let i = 0; i < PLUME.puffs; i++) {
    const turn = time / PLUME.life + own + (i + 0.7 * ownOf(id, 60 + i)) / PLUME.puffs;
    const age = turn % 1;
    const [x, y] = stackAt(time - age * PLUME.life);
    // Each a little to one side as it goes, or they are beads on a string.
    const out =
      (ownOf(id, 80 + i + PLUME.puffs * (Math.floor(turn) % 64)) - 0.5) * PLUME.spread * age;
    const blown = (age * PLUME.life * PLUME.drift * strength) / pen.metersPerPx;
    smoke(
      pen,
      x + pen.rx * out + dir[0] * blown,
      y + pen.ry * out + dir[1] * blown,
      age,
      ...SMOKES[0],
      true,
      true,
    );
  }
  if (time >= (stacks.at(-1)?.[0] ?? 0) + PLUME.every) stacks.push(now);
}

/** What rises from a vendor's buckets or basket, and goes with the wind. */
export function steam(pen: Pen, agent: VisibleAgent, x: number, y: number) {
  const { box, fx, fy, rx, ry } = pen;
  const { prop, stand } = agent.peddler!;
  const { dir, strength } = pen.frame.weather.wind ?? { dir: [1, 0], strength: 0 };
  const [cols, rows] = STEAM.from[pen.size]!;
  const far = Math.hypot(fx, fy) || 1;
  const reach = (x: number, y: number) =>
    Math.min((cols * pen.wide * far) / Math.abs(x), (rows * pen.tall * far) / Math.abs(y));
  const [right, ahead] = [reach(rx, ry), stand?.ready && prop !== 'basket' ? reach(fx, fy) : 0];
  const wisps = STEAM.wisps[+!!stand?.ready]!;
  const before = pen.flags;
  pen.base = HIGH.goods;
  for (const side of prop === 'basket' ? [1] : [-1, 1])
    for (let i = 0; i < wisps; i++) {
      const turn = pen.time / STEAM.life + ownOf(idOf(agent), 41 + side) + i / wisps;
      const age = turn % 1;
      const out = age * (STEAM.drift[0] + STEAM.drift[1] * Math.min(1, strength)) * box[0];
      // It wavers as it goes, each its own way.
      const aside = Math.sin(5 * age + 6 * sample(i, Math.floor(turn), 29)) * age * box[0];
      mark(
        pen,
        STEAM.marks[Math.floor(age * STEAM.marks.length)]!,
        x + rx * right * side + fx * ahead + dir[0] * out - dir[1] * aside,
        y + ry * right * side + fy * ahead + dir[1] * out + dir[0] * aside,
        mixed(...STEAM.colors, age),
      );
    }
  pen.base = 0;
  pen.flags = before;
}
