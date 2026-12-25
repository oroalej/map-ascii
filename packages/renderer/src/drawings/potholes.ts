/**
 * A pothole, from straight above (life/potholes.ts): a ragged rim of broken asphalt round a dark hole,
 * which the rain fills from its middle, and a few loose stones beside it. And what flies when a wheel
 * goes through one: water to both sides, or grit and dust where it is dry.
 */
import { flungTo } from '../life/flung';
import { sample } from '../life/random';
import { DROPS, eachOfRing, RINGS } from '../life/rings';
import type { WorksThing } from '../life/street-works';
import { framed, Role, type Stamp } from './stamps';

export const POTHOLE = {
  /** How many shapes they come in. */
  shapes: 16,
  /** How far the asphalt is broken all round it, m, which is drawn as its rim. */
  rim: 0.12,
  /** How far that runs in and out, as a share of its size: twice, three and five times round. */
  ragged: [0.08, 0.12, 0.08],
  /** From how large a character on it is too small for stones beside it, m; and how many there are. */
  stones: 0.6,
  strewn: 0.26,
} as const;

const TAGS = { lobe: 1, rim: 2, stone: 3, bed: 4, water: 5 } as const;
/** Its rim by which side of the hole it is on: as it mostly is, and as it is here and there. */
const RIM = {
  left: '{(',
  right: '})',
  up: '^"',
  down: 'wu',
  leftup: '/,',
  rightup: '\\.',
  leftdown: '\\`',
  rightdown: "/'",
} as const;
const STONES = ".,'*",
  WAVES = '~s-~';

/** Which of the shapes one has: with one for each, there would be a drawing for each on the sheet. */
export const shapeOf = ({ look = 0 }: WorksThing) => look % POTHOLE.shapes;

/**
 * One of them, `angle` radians clockwise from facing right, a character covering `wide` by `tall` m:
 * at its real size, but never less than a character.
 */
export function potholeStamp(
  thing: WorksThing,
  angle: number,
  [wide, tall]: readonly [number, number],
): Stamp {
  const { length, width, amount = 0 } = thing;
  const { rim, ragged, stones, strewn } = POTHOLE;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [long, broad] = [length / 2 + rim, width / 2 + rim];
  // From afar one of two characters has a side each, and says more than a single one.
  const across = (2 * Math.hypot(long * cos, broad * sin)) / wide;
  const cols = Math.max(1, Math.round(across + (across < 2 ? 0.4 : 0.2))),
    rows = Math.max(1, Math.round((2 * Math.hypot(long * sin, broad * cos)) / tall));
  const shape = shapeOf(thing);
  const own = (n: number, tag: number) => sample(shape, n, tag);
  const lobes = ragged.map((by, i) => [by, [2, 3, 5][i]!, own(i, TAGS.lobe) * 2 * Math.PI] as const); // prettier-ignore
  /** How far from its middle a character is: 1 at its edge. */
  const far = (col: number, row: number) => {
    const x = ((2 * col + 1) / cols - 1) * Math.hypot(long * cos, broad * sin),
      y = ((2 * row + 1) / rows - 1) * Math.hypot(long * sin, broad * cos);
    const [u, v] = [(x * cos + y * sin) / long, (y * cos - x * sin) / broad];
    const turn = Math.atan2(v, u);
    return Math.hypot(u, v) / lobes.reduce((edge, [by, times, from]) => edge + by * Math.sin(times * turn + from), 1); // prettier-ignore
  };
  // In a row or two there is no room for a corner less.
  const has = (col: number, row: number) =>
    col >= 0 && row >= 0 && col < cols && row < rows && (rows < 3 || cols < 3 || far(col, row) < 1.04); // prettier-ignore
  const cells = Array.from({ length: cols * rows }, (_, at) => at).filter((at) =>
    has(at % cols, Math.floor(at / cols)),
  );
  const sides = (col: number, row: number) => ({
    left: !has(col - 1, row),
    right: !has(col + 1, row),
    up: !has(col, row - 1),
    down: !has(col, row + 1),
  });
  // Where it is only a row or two its rim is at its ends, and the rest is the hole.
  let room = cells
    .filter((at) => {
      const { left, right, up, down } = sides(at % cols, Math.floor(at / cols));
      return !left && !right && (rows < 3 || (!up && !down));
    })
    .map((at) => [at, far(at % cols, Math.floor(at / cols))] as const)
    .sort(([, a], [, b]) => a - b)
    .map(([at]) => at);
  // Two characters have a side each, and one of them is under water once it is half full.
  if (!room.length && cells.length > 1) {
    const here = own(0, TAGS.rim) > 0.5;
    room = cells.filter((at) => (cols > 1 ? at % cols === +here : Math.floor(at / cols) > 0));
  }
  const full = Math.max(+(amount > 0 && room.length > 2), Math.round(amount * room.length));
  const water = new Set(room.slice(0, full));
  const glint = Math.min(...room.slice(0, full));

  const margin = wide < stones ? 1 : 0;
  return framed(cols + 2 * margin, rows + 2 * margin, (c, r) => {
    const [col, row] = [c - margin, r - margin];
    const at = row * cols + col;
    const dice = (tag: number) => own((row + 1) * 32 + col, tag);
    if (!has(col, row)) {
      const beside = has(col - 1, row) || has(col + 1, row) || has(col, row - 1) || has(col, row + 1); // prettier-ignore
      if (!beside || dice(TAGS.stone) >= strewn) return undefined;
      return [Role.faint, STONES[Math.floor(dice(TAGS.bed) * STONES.length)]!];
    }
    if (cells.length === 1) return [amount < 0.5 ? Role.paint : Role.crown, '%'];
    if (water.has(at))
      return at === glint && full > 2
        ? [Role.pale, "'"]
        : [Role.cloth, WAVES[Math.floor(dice(TAGS.water) * (cols > 2 ? 4 : 2))]!];
    if (cols > 2 && room.includes(at)) return [Role.faint, dice(TAGS.bed) < 0.3 ? '.' : ' '];
    const { left, right, up, down } = sides(col, row);
    const [x, y] = [left === right ? '' : left ? 'left' : 'right', up === down ? '' : up ? 'up' : 'down']; // prettier-ignore
    const [mostly, some] = RIM[(rows === 1 ? x : `${x}${y}`) as keyof typeof RIM] ?? '%%';
    const roll = dice(TAGS.rim);
    // The light comes from the upper left, and so falls on the wall across from it.
    return [
      right || down ? Role.paint : Role.roof,
      cells.length > 4 && roll < 0.16
        ? '%'
        : roll < 0.72
          ? mostly!
          : rows > 2
            ? some!
            : y
              ? '%'
              : mostly!,
    ];
  });
}

/** What a wheel throws out of one (life/pothole-hits.ts). */
export const SPLASH = {
  /** All of it is over by then, s after the wheel was in it. */
  seconds: 0.98,
  /** How many drops fly to each side, at the lowest speed and at 10 m/s; from afar there is room for so many a character of their way. */
  drops: [20, 34],
  room: 6,
  /**
   * How far forward they go, radians from straight to its side: most of them a little, and those the
   * furthest, as the wave off a tire does. And how much of the way, those at its edge and the others.
   */
  leans: [-0.4, 1.1],
  far: 0.3,
  outer: [0.86, 1],
  inner: [0.4, 0.85],
  /** How long the shortest and the longest are in the air, and how much later the last one leaves, s. */
  flies: [0.28, 0.5],
  after: 0.12,
  /** From the first white of the water to a drop, and to a wet spot on the asphalt. */
  colors: [0xf2f9fc, 0x9cbfd2, 0x2a3942],
  /** Out of a dry one: how many stones, how far they jump, m, and the dust that hangs there. */
  grit: 5,
  jumps: [0.15, 0.8],
  stone: [0xd0ac80, 0x3c3228],
  puffs: 4,
  dust: [0xa89880, 0x24201c],
} as const;

/** One character of it: where, m ahead of the hole's middle and right of it, and how far from one color to the next. */
export type Fleck = readonly [
  glyph: string,
  ahead: number,
  right: number,
  paint: readonly [from: number, to: number, at: number],
  /** Whether it is up in the air, over whoever stands there. */
  up?: boolean,
];
const mix = ([from, to]: readonly [number, number], at: number) => from + (to - from) * at;
/** Lines by which way they go on the screen, an eighth of a turn each, clockwise from the right. */
const DASHES = '-\\|/';

/**
 * What flies `age` seconds after a wheel went through one: a pure function of that, so it moves as
 * evenly as the pictures come. `angle` is which way the wheel went, radians clockwise from facing
 * right, and `wide` how many m a character covers.
 */
export function splashAt(
  { length, width, hit }: Pick<WorksThing, 'length' | 'width' | 'hit'>,
  age: number,
  seed: number,
  angle: number,
  wide: number,
): Fleck[] {
  const out: Fleck[] = [];
  if (!hit || age < 0 || age >= SPLASH.seconds) return out;
  const { speed, reach } = hit;
  const { from, to } = flungTo({ width }, hit);
  /** Where what flies `lean` forward starts, m from its middle: outside its rim, which stays to be seen. */
  const edge = (lean: number) =>
    1 /
      Math.hypot(
        Math.sin(lean) / (length / 2 + POTHOLE.rim),
        Math.cos(lean) / (width / 2 + POTHOLE.rim),
      ) +
    0.5 * wide;
  const own = (n: number, tag: number) => sample(seed, n, tag);
  const hard = Math.min(1, Math.max(0, (speed - 4) / 6));
  if (reach <= 0) return dust(age, own, hard, edge);
  const { drops, room, leans, far, outer, inner, flies, after, colors } = SPLASH;
  const each = Math.min(Math.round(mix(drops, hard)), Math.ceil((room * reach) / wide));
  for (const side of [-1, 1])
    for (let i = 0; i < each; i++) {
      const n = i * 2 + +(side > 0);
      const lean = mix(leans, ((i + 0.15 + 0.7 * own(n, 21)) / each) ** 1.25);
      // Every other one goes far, and is the edge of the fan; the rest fill it.
      const share =
        Math.max(0.35, 1 - 0.65 * Math.abs(lean - far)) * mix(i & 1 ? inner : outer, own(n, 22));
      const air = mix(flies, share);
      const at = (age - after * own(n, 23)) / air;
      if (at < 0) continue;
      // From the rim, or from beside the vehicle that is over it by then.
      const s = +(side > 0);
      const [rim, beside] = [edge(lean), from[s]! && from[s] + 0.5 * wide];
      const starts = Math.max(beside, Math.cos(lean) * rim);
      const flown =
        Math.max(0, to[s]! - Math.max(beside, rim)) * share * (1 - (1 - Math.min(1, at)) ** 1.6);
      const ahead = Math.sin(lean) * (rim + flown),
        right = (starts + Math.cos(lean) * flown) * side;
      if (at < 1) {
        // Stretched by how fast it goes at first, and a drop as it comes down.
        const way = Math.round((angle + side * (Math.PI / 2 - lean)) / (Math.PI / 4)) & 3;
        const glyph =
          at < 0.4 ? DASHES[way]! : at < 0.9 ? "*':*"[Math.floor(4 * own(n, 24))]! : '.';
        out.push([glyph, ahead, right, [colors[0], colors[1], at], true]);
        continue;
      }
      const lies = (at - 1) * air,
        stays = Math.min(0.25 + 0.25 * own(n, 25), SPLASH.seconds - after - flies[1]);
      if (lies < stays) out.push(['.', ahead, right, [colors[1], colors[2], lies / stays]]);
    }
  return out;
}
/** The same out of a dry one: a few stones that jump aside, and dust that spreads and thins. */
function dust(
  age: number,
  own: (n: number, tag: number) => number,
  hard: number,
  edge: (lean: number) => number,
): Fleck[] {
  const out: Fleck[] = [];
  const { grit, jumps, stone, puffs, seconds } = SPLASH;
  for (let i = 0; i < grit; i++) {
    const side = i & 1 ? 1 : -1;
    const [air, stays] = [0.18 + 0.12 * own(i, 31), 0.35 + 0.25 * own(i, 32)];
    if (age >= air + stays) continue;
    const reach = mix(jumps, own(i, 33)) * (0.6 + 0.4 * hard);
    const lean = mix([-0.6, 0.8], own(i, 34)),
      flown = edge(lean) + reach * (1 - (1 - Math.min(1, age / air)) ** 1.6);
    const fades = Math.max(0, (age - air) / stays);
    out.push([
      age < air ? "'" : own(i, 35) < 0.5 ? '.' : ',',
      Math.sin(lean) * flown,
      Math.cos(lean) * flown * side,
      [stone[0], stone[1], fades],
    ]);
  }
  for (let i = 0; i < puffs; i++) {
    const at = age / (seconds * (0.7 + 0.3 * own(i, 36)));
    if (at >= 1) continue;
    const side = i & 1 ? 1 : -1;
    const spreads = 0.25 + 0.7 * Math.sqrt(at);
    const glyph = at < 0.3 ? ':' : at < 0.7 ? '~' : "'";
    out.push([
      glyph,
      (own(i, 37) - 0.6) * 1.4 * spreads,
      side * (edge(0) + spreads * (0.4 + 0.5 * own(i, 38))),
      [SPLASH.dust[0], SPLASH.dust[1], at],
    ]);
  }
  return out;
}

/** Rings on the water in one: where a wheel was, and where the rain falls on it. */
export const RIPPLES = {
  /** When each ring a wheel leaves starts, s after it, and for how long they open, how fast, characters a second. */
  wheel: [0.12, 0.6],
  opens: 1,
  speed: 2.6,
  /** A drop falls into one every so many seconds, if at all: the share of them with one. */
  drops: 2.4,
  share: 0.7,
  color: 0x9db3bb,
} as const;
/** Whether a character of a stamp is water. */
const isWater = (role: number) => role === Role.cloth || role === Role.pale;
/**
 * The rings on the water of `stamp` now, each character by its column and row in it: `hit` is how long
 * ago a wheel went through, s, and `rain` how hard it rains, 0-1.
 */
export function ringsOn(
  { cols, rows, cells }: Stamp,
  seed: number,
  time: number,
  rain: number,
  hit: number | undefined,
  mark: (glyph: string, col: number, row: number, fades: number) => void,
) {
  const water: number[] = [];
  for (let at = 0; at < cols * rows; at++) if (isWater(cells[at * 2 + 1]!)) water.push(at);
  if (water.length < 2) return;
  const wet = new Set(water);
  const open = (at: number, age: number, speed: number, lasts: number) =>
    eachOfRing(age * speed, (part, dx, dy) => {
      const [col, row] = [(at % cols) + dx, Math.floor(at / cols) + dy];
      if (col < 0 || col >= cols || !wet.has(row * cols + col)) return;
      mark(part, col, row, age / lasts);
    });
  const { wheel, opens, speed, drops, share } = RIPPLES;
  if (hit !== undefined && hit < wheel[1] + opens) {
    for (const from of wheel)
      if (hit >= from && hit < from + opens)
        open(water[water.length >> 1]!, hit - from, speed, opens);
    return;
  }
  if (rain <= 0.1) return;
  const beat = time / drops + sample(seed, 0, 41);
  const turn = Math.floor(beat),
    age = (beat - turn) * drops;
  if (age >= DROPS.ring || sample(seed, turn, 42) >= share * rain) return;
  open(water[Math.floor(sample(seed, turn, 43) * water.length)]!, age, RINGS.drop, DROPS.ring);
}
