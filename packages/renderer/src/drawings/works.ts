/**
 * Where a crew digs up a street, from straight above: the hole, what came out of it, the new
 * asphalt and the cones (`WorksThing`), and what each of the crew does with their hands.
 */
import { WORKS } from '../characters';
import { sample } from '../life/exhaust';
import type { StreetWork, Tool, WorksThing } from '../life/street-works';
import { siteStamp } from './construction';
import { isStore, storeStamp } from './stores';
import { potholeStamp } from './potholes';
import { isSlab, slabStamp } from './slabs';
import { artStamp, framed, Role, type Art, type Stamp } from './stamps';
import { leftStamp } from './wreck';

/** What a crew wears and carries, and the red and green a flagger holds out. */
export const CREW = {
  hat: 0xffd92e,
  vests: [0xff8a2c, 0xc8f04a],
  bag: WORKS.sack,
  steel: 0xc4ced8,
  stop: 0xff4438,
  go: 0x46e06c,
} as const;
/**
 * What a firefighter wears: a yellow helmet and a dark coat with bright bands, never the orange or the
 * lime of a road crew. And their nozzle, and the hoses on the reels of their truck.
 */
export const FIRE_CREW = {
  helmet: 0xffe04a,
  coat: 0x5f6a8c,
  band: 0xe4ff6a,
  nozzle: 0xff7a4a,
  reels: 0xf0d27a,
} as const;
/** What is as small as a person, for each of `SIZES` (characters.ts). */
const SMALL: Partial<Record<WorksThing['kind'], readonly Art[]>> = {
  cone: [[['(o)', 'php']], [['o', 'p']], [['o', 'p']], [['*', 'p']]],
  sack: [[['(&)', 'php']], [['&', 'p']]],
  floodlight: [
    [
      ['.-.', 'ppp'],
      ['(#)', 'pap'],
      ["'-'", 'ppp'],
    ],
    [['[#]', 'pap']],
    [['#', 'a']],
  ],
  mixer: [
    [
      ['.-.', 'ppp'],
      ['(@)=', 'plpp'],
      ["'-'", 'ppp'],
    ],
    [['(@)', 'plp']],
    [['@', 'p']],
  ],
};
/** A cone with its lamp lit. */
const LIT_CONE: readonly Art[] = [[['(*)', 'pAp']], [['*', 'A']]];
/** How tall each is, m, for its shadow, and those that grow when there is all of it. The rest is flat. */
export const WORKS_TALL: Partial<Record<WorksThing['kind'], number>> = {
  ...{ cone: 0.7, sack: 0.5, mixer: 1.4, hut: 2.5, barrier: 0.9 },
  ...{ dump: 1.3, soil: 1, sand: 1.2, gravel: 1, blocks: 1.4, bars: 0.4 },
  ...{ poles: 1.1, reels: 1.8, transformers: 1.4 },
};
/** What stands about on a building site: what each is filled with. */
const STACKS: Partial<Record<WorksThing['kind'], string>> = { hut: '=', blocks: '#', bars: '=' };
/** From thin at its edge to thick in its middle. */
const THICK = { soil: '.:%%#', sand: '.::%%', gravel: '.:oo8', dump: '~%&#$' } as const;

/**
 * One of them, `angle` radians clockwise from facing right, a character covering `wide` by `tall` m:
 * at its real size, but never less than a character.
 */
export function worksStamp(
  thing: WorksThing,
  size: number,
  angle: number,
  [wide, tall]: readonly [number, number],
): Stamp {
  const { kind, length, width, amount = 1 } = thing;
  if (kind === 'lot' || kind === 'building') return siteStamp(thing, angle, [wide, tall]);
  if (kind === 'skid' || kind === 'shards') return leftStamp(thing, angle, [wide, tall]);
  if (kind === 'pothole') return potholeStamp(thing, angle, [wide, tall]);
  if (isSlab(kind)) return slabStamp(thing, angle, [wide, tall]);
  if (isStore(kind)) return storeStamp({ ...thing, kind }, angle, [wide, tall]);
  const small = kind === 'cone' && thing.lamp ? LIT_CONE : SMALL[kind];
  if (small) return artStamp(small[size] ?? small.at(-1)!);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  const heap = kind === 'soil' || kind === 'sand' || kind === 'gravel' || kind === 'dump';
  // None is so narrow that it would have gaps.
  const long = Math.max(length, (ax * wide + ay * tall) * 0.95),
    broad = Math.max(width, (ax * tall + ay * wide) * 0.95);
  const cols = Math.max(1, Math.round((ax * long + ay * broad) / wide)),
    rows = Math.max(1, Math.round((ay * long + ax * broad) / tall));
  /** How far in from its edge a character is, 0 to 1 in its middle, and less than 0 outside. */
  const inside = (col: number, row: number) => {
    const x = (col + 0.5 - cols / 2) * wide,
      y = (row + 0.5 - rows / 2) * tall;
    const u = Math.abs(x * cos + y * sin) / (long / 2),
      v = Math.abs(y * cos - x * sin) / (broad / 2);
    return 1 - (heap ? Math.hypot(u, v) * 0.95 : Math.max(u, v));
  };
  const has = (col: number, row: number) => inside(col, row) >= 0;
  return framed(cols, rows, (col, row) => {
    const deep = inside(col, row);
    if (deep < 0) return undefined;
    const dice = sample(col, row, 5);
    // Stripes across, red and white.
    if (kind === 'barrier') return [(row + col) & 1 ? Role.roof : Role.paint, '='];
    const stack = STACKS[kind];
    if (stack) return [(kind === 'bars' ? row + col : row) & 1 ? Role.roof : Role.lit, stack];
    if (heap) {
      const ramp = THICK[kind];
      const at = (deep * (0.7 + 0.6 * amount) + dice * 0.25) * ramp.length;
      const glyph = ramp[Math.min(ramp.length - 1, Math.floor(at))]!;
      // The light comes from the upper left.
      const side = (col + 0.5) / cols + (row + 0.5) / rows - 1;
      // Bags, cartons and plastic, whatever color those are.
      if (kind === 'dump') return [[Role.lit, Role.paint, Role.paint, Role.roof, Role.shade][Math.floor(sample(col, row, 6) * 5)]!, glyph]; // prettier-ignore
      return [side < -0.2 ? Role.lit : side > 0.3 ? Role.shade : Role.paint, glyph];
    }
    const [left, right, up, down] = [
      !has(col - 1, row),
      !has(col + 1, row),
      !has(col, row - 1),
      !has(col, row + 1),
    ];
    // Broken asphalt all round, which has the light on the side away from it.
    if (left || right || up || down)
      return [
        right || down ? Role.paint : Role.shade,
        dice < 0.3 ? (up ? '"' : down ? ',' : '%') : '#',
      ];
    // Its bottom is lost in the dark as it gets deeper.
    return [Role.faint, dice < 0.7 - 0.7 * amount ? ':' : dice < 1 - 0.8 * amount ? '.' : ' '];
  });
}

/** Whether it is done with a tool: whoever hauls, pushes or directs traffic has a figure of their own. */
export const isTool = (work: StreetWork | undefined): work is Tool =>
  work !== undefined && work in WORK;
type Step = readonly [
  turned: number,
  reach: number,
  end: string,
  color?: number,
  /** Water on its way from there: how many m off, and what is seen of it there, side by side. */
  water?: readonly (readonly [far: number, drops: string])[],
];
type Work = {
  rate: number;
  pose: number;
  does: readonly Step[];
  /** How far to either side one of their strokes goes from the last, rad. */
  strays?: number;
  /** From which step on what they dig up flies to where they throw it, and until which. */
  flies?: readonly [from: number, until: number];
  /** Done once, from when they began: `worked` tells for how many s they are at it. */
  once?: true;
};
/** A bucket from above, full and empty, and the water that flies out of it. */
export const BUCKET = { water: 0x9fd8ff, empty: 0xff9a5c } as const;
const thrown = (...water: NonNullable<Step[4]>): Step => [0, 1.1, 'O', BUCKET.empty, water];
/**
 * What each work looks like from above: so many steps a second, as which step of `idle`
 * (figures/people.ts) whoever does it is drawn, and step by step how many eighths they have turned to
 * their right, or their arm if they are at rest, how many m that reaches, and what is at its end:
 * `T` is a bar across it. From one step to the next it all moves on evenly. Whoever throws something
 * somewhere (`VisibleAgent.throws`) has turned there after two eighths, however far that is; water
 * flies on over whatever is before them.
 */
export const WORK: Readonly<Record<Tool | 'carry', Work>> = {
  dig: {
    rate: 2.8,
    pose: 10,
    strays: 0.2,
    does: [
      [0, 0.75, '0'],
      [0, 1.4, '0'],
      [0, 1.4, '%', WORKS.soil],
      [0, 0.95, '%', WORKS.soil],
      [1, 0.95, '%', WORKS.soil],
      [2, 1, '%', WORKS.soil],
      [2, 1.5, '0'],
      [2, 1.2, '0'],
      [1, 0.9, '0'],
    ],
    flies: [6, 7.4],
  },
  // It shakes in their hands.
  drill: { rate: 9, pose: 10, does: [0.72, 0.8].map((reach): Step => [0, reach, 'H']) },
  // Out, down, and back towards them.
  rake: {
    rate: 2.2,
    pose: 10,
    strays: 0.35,
    does: [0.85, 1.75, 1.8, 1.5, 1.15].map((reach): Step => [0, reach, 'T']),
  },
  // Up, where the arm hides it, and down: a few blows, and a look at them.
  hammer: {
    rate: 4.5,
    pose: 10,
    does: Array.from('0101010111101010101011111010101111111', (down): Step => [0, 0.95, +down ? 'T' : '']), // prettier-ignore
  },
  // Now and then they look aside.
  lean: {
    rate: 0.45,
    pose: 10,
    does: Array.from('0000100000220000001', (way): Step => [[0, 1, -1][+way]!, 0.75, '0']),
  },
  // Both hands down to a bag; and one beside them, for whoever is but a character.
  lift: { rate: 0, pose: 10, does: [[0, 0, '']] },
  carry: { rate: 0, pose: 10, does: [[2, 0.8, '&', CREW.bag]] },
  // Back, forward, and it flies (`TOSS`).
  load: {
    rate: 8,
    pose: 10,
    does: [...[2, 2, 3, 3, 2, 1].map((back): Step => [back, 0.8, '&', CREW.bag]), [0, 0.8, '']],
    once: true,
  },
  // A sign out to their right; to let them go they beckon with the other arm.
  stop: { rate: 0, pose: 0, does: [[2, 1.4, '##', CREW.stop]] },
  go: { rate: 0, pose: 0, does: [[2, 1.4, '##', CREW.go]] },
  // The nozzle in both hands, right ahead of them, and it pushes back.
  hose: {
    rate: 1.6,
    pose: 10,
    does: [1, 1.15].map((reach): Step => [0, reach, '#', FIRE_CREW.nozzle]),
  },
  // Full before them, far back to their left, and out it goes: the water flies on in a widening bow
  // while they stand there with the empty bucket. All of that within the 1.5 s they stop for
  // (life/fire-crew.ts).
  bucket: {
    rate: 4,
    pose: 10,
    once: true,
    does: [
      [0, 0.8, '0', BUCKET.water],
      [-3, 0.9, '0', BUCKET.water],
      [-3, 0.9, '0', BUCKET.water],
      thrown([1.9, ':~:']),
      thrown([2, '~'], [2.6, ':~:']),
      thrown([2.6, ':'], [3.2, "'.'"]),
      [0, 0.8, 'O', BUCKET.empty],
    ],
  },
  // A hand at their ear, with the phone in it (drawings/wreck.ts `HELD`).
  phone: { rate: 0, pose: 3, does: [[0, 0, '']] },
  // The pen goes over the pad and back.
  note: { rate: 2, pose: 10, does: ['[]', '[/'].map((end): Step => [0, 0.6, end, 0xfff6da]) },
  // A broom from one side to the other.
  sweep: { rate: 1.6, pose: 10, does: [1, 0, -1, 0].map((way): Step => [way, 1.4, 'T', 0xe0b45c]) },
  // The head of a grass cutter, from side to side: it spins too fast to be seen.
  mow: {
    rate: 3.2,
    pose: 10,
    does: [1, 0.6, -0.3, -1, -0.6, 0.3].map((way, i): Step => [
      way,
      1.5,
      i & 1 ? 'x' : '+',
      0xc8ccd4,
    ]),
  },
  hook: { rate: 1.5, pose: 10, does: [0.6, 0.9].map((reach): Step => [0, reach, 'J']) },
};
/**
 * A bag on its way into the truck: when they let go of it and for how long it flies, s, from where,
 * m ahead of them, how far, and how high, characters.
 */
export const TOSS = { from: 0.75, lasts: 0.5, ahead: 0.9, far: 1.6, high: 0.4 } as const;

/** Where someone is `at` in a round of so many steps, evenly from each to the next (Catmull-Rom). */
export function between(does: readonly Step[], at: number, of: 0 | 1): number {
  const step = Math.floor(at),
    t = at - step;
  const [a, b, c, d] = [-1, 0, 1, 2].map(
    (by) => does[(step + by + does.length) % does.length]![of],
  );
  return (
    b! + 0.5 * t * (c! - a! + t * (2 * a! - 5 * b! + 4 * c! - d! + t * (3 * (b! - c!) + d! - a!)))
  );
}
