import type { Act } from '../act';
import { statue, statueSize } from '../andas';
import { carve, placeOn, poseOn, sizeOf, type Pose } from '../crafts';
import { clamp, mix, On, type Ink, type Stage } from '../stage';
import { wake } from '../vessels';

/** How long the great boat and its beam are, m, and how many characters it takes at least. */
const GREAT = { length: 30, beam: 12, least: 25 };
/** The boats that pull it: how long one is, m and in characters at least, and how many go abreast. */
const LONG = { length: 14, least: 9 },
  ABREAST = 3;
/** Lengths from one to the next in a row, and how far apart the rows are in the river, m. */
const NEXT = 1.3,
  LANE = 7.4;
const WOOD: Ink = 0xc07a40,
  DECK: Ink = 0xe8a850,
  ROPE: Ink = 0xf0dca8,
  FLAME: Ink = 0xffc050;
const BLOOMS: readonly Ink[] = [0xff7fae, 0xffffff, 0xffd23f, 0xff5a66, 0x8fd07a];
const SHIRTS: readonly Ink[] = [0xf6f0e2, 0xf2c23a, 0xe8604a, 0xd8c8a0, 0x8fb4e0];

export const tow: Act<'tow'> = (stage, { path, boats, speed = 3, start = 0 }, time, seed) => {
  const route = stage.route(path);
  if (!route.length) return;
  const size = sizeOf(stage, GREAT.length, GREAT.least);
  const long = Math.max(LONG.length, LONG.least * stage.wide);
  const rows = Math.ceil(boats / ABREAST);
  /** How far ahead of its middle a row of boats is, m: the ropes begin at its bow. */
  const aheadOf = (row: number) => (GREAT.length / 2) * size + long * (1.1 + row * NEXT);
  // All of them go by before the first ones come again.
  const lap = route.length + aheadOf(rows) + GREAT.length * size * 2;
  const gone = (start + time * speed) % lap;
  const pose = poseOn(route, gone, GREAT.length, size);

  wake(stage, route, gone - (GREAT.length / 2) * size, (GREAT.beam / 2) * size * 0.7, 0.45);
  const lanes = Array.from({ length: ABREAST }, (_, lane) => (lane - (ABREAST - 1) / 2) * Math.max(LANE, stage.tall * 2.9)); // prettier-ignore
  const placeAt = (at: number, aside: number): [number, number] => {
    const { x, y, angle } = route.after(at);
    return [x - Math.sin(angle) * aside, y + Math.cos(angle) * aside];
  };
  // One rope to every lane of boats, from its bow to the first of them.
  const bow = placeOn(pose, GREAT.length * 0.5, 0);
  lanes.forEach((aside, lane) => {
    const last = Math.ceil((boats - lane) / ABREAST) - 1;
    const near = gone + aheadOf(0) - long / 2;
    if (near < route.length) stage.line(bow, placeAt(near, aside), ROPE, { on: On.water });
    for (let at = near; at < Math.min(route.length, gone + aheadOf(last)); at += stage.wide)
      stage.mark(...placeAt(at, aside), '-', ROPE, On.water);
  });
  for (let n = 0; n < boats; n++) {
    const row = Math.floor(n / ABREAST);
    const own = seed * 256 + n;
    // The lanes don't keep in line with each other.
    const at = gone + aheadOf(row) + (stage.dice(own, 61) - 0.5) * long * 0.2 + ((n % ABREAST) % 2) * long * 0.3; // prettier-ignore
    if (at > route.length || at < 0) continue;
    longBoat(stage, ...placeAt(at, lanes[n % ABREAST]!), Math.cos(pose.angle) > 0, own);
  }
  if (gone < route.length + GREAT.length) great(stage, pose, size, seed);
};

/** Seen from its side: a row of heads over the hull, which is as long as `CREW` and both its ends. */
const CREW = 7;
/** A dugout full of people, who dip their paddles together. */
function longBoat(stage: Stage, x: number, y: number, right: boolean, own: number) {
  if (!stage.sees(x, y, stage.wide * CREW)) return;
  const [col, row] = [Math.floor(x / stage.wide) - (CREW >> 1), Math.floor(y / stage.tall)];
  // Still water close round it, so it stands apart from the river and from the others.
  for (let i = -2; i <= CREW + 1; i++)
    for (let down = -1; down <= 1; down++) stage.clear(col + i, row + down, On.water);
  const dips = stage.beat(1.6, stage.dice(own, 62)) & 1;
  for (let i = 0; i < CREW; i++) {
    const shirt = SHIRTS[Math.floor(stage.dice(own * 8 + i, 63) * SHIRTS.length)]!;
    stage.set(col + i, row - 1, i % 2 ? 'o' : '8', shirt);
    stage.set(col + i, row, '=', WOOD);
    if (i % 2 === dips) stage.set(col + i, row + 1, dips ? "'" : right ? '/' : '\\', dips ? 0xdff2ff : 0xd8b888, On.water); // prettier-ignore
  }
  stage.set(col - 1, row, right ? '\\' : '<', WOOD);
  stage.set(col + CREW, row, right ? '>' : '/', WOOD);
  // Every other one has a torch at its bow.
  if (own % 2 === 0)
    torch(stage, (col + (right ? CREW + 0.5 : -0.5)) * stage.wide, (row - 0.5) * stage.tall, own, stage.wide * 7); // prettier-ignore
}

/** A flame that licks, and its light. */
function torch(stage: Stage, x: number, y: number, own: number, reach: number) {
  const lick = stage.dice(own, stage.beat(6, stage.dice(own, 64)) & 1023);
  stage.mark(x, y, lick < 0.4 ? '*' : lick < 0.7 ? '^' : '!', mix(FLAME, 0xffffff, lick * 0.5), On.lit); // prettier-ignore
  stage.glow(x, y, reach, 0xff9a3a, 0.35 + 0.12 * lick);
}

/** Flowers and garlands round its deck, lights along its sides, and the statue in the middle. */
function great(stage: Stage, pose: Pose, size: number, seed: number) {
  const { length, beam } = GREAT;
  const { x, y } = pose;
  if (!stage.sees(x, y, length * size * 2)) return;
  stage.glow(x, y, length * size * 1.9, 0xffb040, 0.85);
  const shape = (u: number, v: number) => {
    const s = (2 * u) / length;
    // Pointed at both ends, as the river boats are.
    return Math.abs(v) / ((beam / 2) * (1 - 0.75 * Math.abs(s) ** 2.6));
  };
  carve(
    stage,
    pose,
    [length, beam],
    (u, v) => {
      const out = shape(u, v);
      if (out > 1) return undefined;
      const own = Math.round(u * 1.3) * 64 + Math.round(v);
      if (out > 0.72) return ['#', WOOD];
      if (out > 0.4) return [stage.dice(own & 4095, 65) < 0.5 ? '@' : '%', BLOOMS[Math.floor(stage.dice(own & 4095, 66) * BLOOMS.length)]!]; // prettier-ignore
      return ['=', DECK];
    },
    { rim: true },
  );
  const lights = 18;
  for (let i = 0; i < lights; i++) {
    const side = i & 1 ? 1 : -1;
    const u = ((i >> 1) / (lights / 2 - 1) - 0.5) * length * 0.86;
    const v = side * (beam / 2) * (1 - 0.75 * Math.abs((2 * u) / length) ** 2.6);
    const [lx, ly] = placeOn(pose, u, v);
    const lick = stage.dice(seed * 64 + i, stage.beat(5, i / 7) & 1023);
    stage.mark(lx, ly, lick < 0.5 ? 'i' : '!', mix(0xffe58a, 0xff9a2e, clamp(lick)), On.lit);
  }
  const [, high] = statueSize(stage);
  statue(stage, x, y - high / 2 + stage.tall * 1.5);
}
