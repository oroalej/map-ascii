import type { Act } from '../act';
import { burden } from '../andas';
import { carve, placeOn, poseOn, seated, type Pose } from '../crafts';
import { clamp, mix, On, type Ink, type Stage } from '../stage';
import { BLOOMS, paddled, wake } from '../vessels';

/** How long the great boat and its beam are, m. */
const GREAT = { length: 20, beam: 8 };
/** The boats that pull it, m, how many paddle one, and how many of them go abreast. */
const LONG = { length: 11, width: 1.5, heads: 8 },
  ABREAST = 3;
/** Lengths from one to the next in a row, and how far apart the rows are in the river, m. */
const NEXT = 1.3,
  LANE = 5.5;
const WOOD: Ink = 0xc07a40,
  DECK: Ink = 0xe8a850,
  ROPE: Ink = 0xf0dca8,
  FLAME: Ink = 0xffc050;

export const tow: Act<'tow'> = (stage, { path, boats, speed = 3, start = 0 }, time, seed) => {
  const route = stage.route(path);
  if (!route.length) return;
  const { length, beam } = GREAT;
  const long = LONG.length;
  const rows = Math.ceil(boats / ABREAST);
  /** How far ahead of its middle a row of boats is, m: the ropes begin at its bow. */
  const aheadOf = (row: number) => length / 2 + long * (1.1 + row * NEXT);
  // All of them go by before the first ones come again.
  const lap = route.length + aheadOf(rows) + length * 2;
  const gone = (start + time * speed) % lap;
  const pose = seated(stage, poseOn(route, gone, length), [length, beam]);

  wake(stage, route, gone - length / 2, beam * 0.35, 0.45);
  const lanes = Array.from({ length: ABREAST }, (_, lane) => (lane - (ABREAST - 1) / 2) * LANE);
  const placeAt = (at: number, aside: number): [number, number] =>
    placeOn(route.after(at), 0, aside);
  // One rope to every lane of boats, from its bow to the first of them.
  const bow = placeOn(pose, length / 2, 0);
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
    const [x, y] = placeAt(at, lanes[n % ABREAST]!);
    const boat = { ...poseOn(route, at, long), x, y };
    paddled(stage, boat, [long, LONG.width], LONG.heads, own, 1);
    // Every other one has a torch at its bow.
    if (own % 2 === 0) torch(stage, ...placeOn(boat, long * 0.46, 0), own);
  }
  if (gone < route.length + length) great(stage, pose, seed);
};

/** A flame that licks, and its light, m. */
const TORCH = 6;
function torch(stage: Stage, x: number, y: number, own: number) {
  const lick = stage.dice(own, stage.beat(6, stage.dice(own, 64)) & 1023);
  stage.mark(x, y, lick < 0.5 ? '*' : '%', mix(FLAME, 0xffffff, lick * 0.5), On.lit);
  stage.glow(x, y, TORCH, 0xff9a3a, 0.35 + 0.12 * lick);
}

/** Lights along both its sides, m from one to the next. */
const LIGHTS = 2;
/** Flowers and garlands round its deck, lights along its sides, and the statue in the middle. */
function great(stage: Stage, pose: Pose, seed: number) {
  const { length, beam } = GREAT;
  const { x, y } = pose;
  if (!stage.sees(x, y, length * 2)) return;
  stage.glow(x, y, length * 1.5, 0xffb040, 0.85);
  /** Half its beam `u` m ahead of its middle: pointed at both ends, as the river boats are. */
  const broad = (u: number) => (beam / 2) * (1 - 0.75 * Math.abs((2 * u) / length) ** 2.6);
  carve(
    stage,
    pose,
    [length, beam],
    (u, v) => {
      const out = Math.abs(v) / broad(u);
      if (out > 1) return undefined;
      const own = (Math.round(u * 1.3) * 64 + Math.round(v * 1.3)) & 4095;
      if (out > 0.78) return ['#', WOOD];
      if (out > 0.4) return [stage.dice(own, 65) < 0.5 ? '@' : '%', BLOOMS[Math.floor(stage.dice(own, 66) * BLOOMS.length)]!]; // prettier-ignore
      return ['=', DECK];
    },
    { rim: true },
  );
  const pitch = Math.max(LIGHTS, stage.wide * 2);
  const count = Math.floor((length * 0.86) / pitch);
  for (let i = 0; i <= count; i++)
    for (const side of [-1, 1]) {
      const u = (i - count / 2) * pitch;
      const lick = stage.dice(seed * 64 + i * 2 + (side > 0 ? 1 : 0), stage.beat(5, i / 7) & 1023);
      stage.mark(...placeOn(pose, u, side * broad(u) * 0.95), lick < 0.5 ? '*' : "'", mix(0xffe58a, 0xff9a2e, clamp(lick)), On.lit); // prettier-ignore
    }
  burden(stage, 'image', x, y, pose.angle, true);
}
