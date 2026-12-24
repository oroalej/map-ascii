/**
 * Where a crew digs up a street, from straight above: the hole, what came out of it, the new
 * asphalt and the cones (`WorksThing`), and what each of the crew does with their hands.
 */
import { WORKS } from '../characters';
import { sample } from '../life/exhaust';
import type { StreetWork, WorksThing } from '../life/street-works';
import { siteStamp } from './construction';
import { artStamp, framed, Role, type Art, type Stamp } from './stamps';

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
/** How tall each is, m, for its shadow, and those that grow when there is all of it. The rest is flat. */
export const WORKS_TALL: Partial<Record<WorksThing['kind'], number>> = {
  ...{ cone: 0.7, sack: 0.5, mixer: 1.4, hut: 2.5 },
  ...{ soil: 1, sand: 1.2, gravel: 1, blocks: 1.4, bars: 0.4 },
};
/** What stands about on a building site: what each is filled with. */
const STACKS: Partial<Record<WorksThing['kind'], string>> = { hut: '=', blocks: '#', bars: '=' };
/** From thin at its edge to thick in its middle; and a patch from old to fresh. */
const THICK = { soil: '.:%%#', sand: '.::%%', gravel: '.:oo8', patch: '.:=#' } as const;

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
  const small = SMALL[kind];
  if (small) return artStamp(small[size] ?? small.at(-1)!);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  const heap = kind === 'soil' || kind === 'sand' || kind === 'gravel';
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
    const stack = STACKS[kind];
    if (stack) return [(kind === 'bars' ? row + col : row) & 1 ? Role.roof : Role.lit, stack];
    if (heap || kind === 'patch') {
      const ramp = THICK[kind];
      const at = heap
        ? (deep * (0.7 + 0.6 * amount) + dice * 0.25) * ramp.length
        : amount * (ramp.length - 1);
      const glyph = ramp[Math.min(ramp.length - 1, Math.floor(at))]!;
      // The light comes from the upper left.
      const side = heap ? (col + 0.5) / cols + (row + 0.5) / rows - 1 : 0;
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

type Step = readonly [
  turned: number,
  reach: number,
  end: string,
  color?: number,
  /** Water on its way from there: how many m off, and what is seen of it there, side by side. */
  flies?: readonly (readonly [far: number, drops: string])[],
];
/** A bucket from above, full and empty, and the water that flies out of it. */
export const BUCKET = { water: 0x9fd8ff, empty: 0xff9a5c } as const;
const thrown = (...flies: NonNullable<Step[4]>): Step => [0, 1.1, 'O', BUCKET.empty, flies];
/**
 * What each work looks like from above: so many steps a second, as which step of `idle`
 * (figures/people.ts) whoever does it is drawn, and step by step how many eighths they have turned to
 * their right, or their arm if they are at rest, how many m that reaches, and what is at its end:
 * `T` is a bar across it. Who hauls has a figure of their own. What they throw flies on over whatever
 * is before them. One that `starts` does so when they have come to a stop, and others at any step.
 */
export const WORK: Readonly<
  Record<
    Exclude<StreetWork, 'haul' | 'push'>,
    { rate: number; pose: number; does: readonly Step[]; starts?: true }
  >
> = {
  dig: {
    rate: 2.2,
    pose: 10,
    does: [
      [0, 1.4, '0'],
      [0, 1.1, '0'],
      [0, 1.4, '%', WORKS.soil],
      [1, 1.4, '%', WORKS.soil],
      [2, 1.4, '%', WORKS.soil],
      [2, 1.7, '0'],
      [1, 1.4, '0'],
    ],
  },
  // It shakes in their hands.
  drill: { rate: 7, pose: 10, does: ['#', 'H'].map((end): Step => [0, 0.7, end]) },
  rake: { rate: 1.2, pose: 10, does: [1.9, 1.2].map((reach): Step => [0, reach, 'T']) },
  hammer: { rate: 4, pose: 10, does: [0.5, 0.95].map((reach): Step => [0, reach, 'T']) },
  lean: { rate: 0, pose: 10, does: [[0, 0.6, '0']] },
  // Up from the ground beside them, and in.
  load: {
    rate: 1.4,
    pose: 10,
    does: [
      [2, 0.8, '&', CREW.bag],
      [0, 0.8, '&', CREW.bag],
      [0, 1.2, '&', CREW.bag],
      [1, 0, ''],
    ],
  },
  // A flag out to their right, still, or waved.
  stop: { rate: 0, pose: 0, does: [[2, 1.4, '##', CREW.stop]] },
  go: { rate: 1.6, pose: 0, does: [2, 1].map((way): Step => [way, 1.4, '##', CREW.go]) },
  // The nozzle in both hands, right ahead of them, and it pushes back.
  hose: {
    rate: 1.6,
    pose: 10,
    does: [1, 1.15].map((reach): Step => [0, reach, '#', FIRE_CREW.nozzle]),
  },
  // Full before them, far back to their left, and out it goes: the water flies on in a widening bow
  // while they stand there with the empty bucket. All of that within the 1.5 s they stop for
  // (life/fire-crew.ts), so it begins as they get there, and until then they only hold it.
  bucket: {
    rate: 4,
    pose: 10,
    starts: true,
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
};
