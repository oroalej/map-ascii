/**
 * The first buses: a truck of the 1910s rebuilt, open on all sides, with one bench behind the other.
 * Worked out for every character it covers (crafts.ts `carve`), and larger than life like the rest
 * of what drives.
 */
import type { SceneCoach } from '@atlas/shared';
import { carve, crew, placeOn, type Dot, type Pose } from './crafts';
import { headlamp } from './rails';
import { dimmed, mix, On, type Ink, type Stage } from './stage';

/** How long and broad it is, m, before it is made larger. */
export const OPEN_BUS = { length: 11.4, width: 4.8 };
/** Where each bench is, m ahead of its middle, and where people sit on it, m to its right. */
const BENCHES = [1.7, 0.15, -1.4, -2.95, -4.5],
  PLACES = [-1.2, -0.4, 0.4, 1.2];
/** How many it takes. */
export const SEATS = BENCHES.length * PLACES.length;
/** Its tail, the driver's place, and where its hood begins and ends, m ahead of its middle. */
const TAIL = -5.5,
  DRIVER = 3.1,
  HOOD = 3.7,
  HOOD_ENDS = 5.5;
/** How far from its middle its sides are, its wheels and its lamps, m. */
const SIDE = 1.75,
  TRACK = 2.1,
  LAMPS = 1.5;
/** Where its wheels are, m ahead of its middle. */
const AXLES = [4.4, -3.3];

const PAINT = 0xd8532f,
  WOOD = 0x8a6238,
  BRASS = 0xffcf5a,
  LAMP = 0xfff2bd,
  STEEL = 0x9aa4b8;
const SHIRTS: readonly Ink[] = [
  0xffffff, 0xf0e2bc, 0x8fc0f0, 0xf2d24a, 0xf0a0b0, 0xa8d090, 0xd8b088,
];
const HEADS: readonly Ink[] = [0xffd070, 0xffd070, 0xe0a070, 0xd09060];

/** The place of the `n`th on board, m ahead of its middle and to its right: the far side first. */
export function seatOf(n: number): readonly [number, number] {
  return [BENCHES[n % BENCHES.length]!, PLACES[Math.floor(n / BENCHES.length) % PLACES.length]!];
}
/** Someone who sits in it, `u` and `v` as `placeOn` has them: a head, and a shirt behind that. */
export function rider(stage: Stage, pose: Pose, own: number, u: number, v: number) {
  const shirt = SHIRTS[Math.floor(stage.dice(own, 71) * SHIRTS.length)]!;
  const straw = stage.dice(own, 72);
  stage.mark(...placeOn(pose, u - 0.32, v), '#', shirt);
  stage.mark(...placeOn(pose, u, v), straw < 0.4 ? 'O' : '@', HEADS[Math.floor(straw * 5) & 3]!);
}

/** Its narrow hood with louvers, `u` and `v` m from the middle of that, and a brass radiator. */
const hoodAt = (u: number, v: number): Dot =>
  u > (HOOD_ENDS - HOOD) / 2 - 0.4 ? ['H', BRASS]
  : Math.abs(v) < 0.4 ? ['=', mix(PAINT, 0xffffff, 0.35)]
  : ['#', PAINT]; // prettier-ignore

/** An open bus with so many of its places taken. */
export function openBus(stage: Stage, pose: Pose, own: number, taken: number) {
  const { length, width } = OPEN_BUS;
  headlamp(stage, pose, length / 2);
  carve(stage, pose, [length + 0.6, width + 0.6], () => [' ', 0]);
  const [hx, hy] = placeOn(pose, (HOOD + HOOD_ENDS) / 2, 0);
  carve(stage, { ...pose, x: hx, y: hy }, [HOOD_ENDS - HOOD, 2.8], hoodAt);
  // Lines are as thick as a character, whichever way it stands.
  const line = (from: readonly [number, number], to: readonly [number, number], glyph: string, ink: Ink) =>
    stage.line(placeOn(pose, ...from), placeOn(pose, ...to), ink, { glyph }); // prettier-ignore
  for (const bench of [DRIVER, ...BENCHES]) line([bench - 0.75, -1.5], [bench - 0.75, 1.5], 'H', WOOD); // prettier-ignore
  line([TAIL, -SIDE], [TAIL, SIDE], '#', dimmed(PAINT, 0.2));
  for (const side of [-1, 1]) {
    line([TAIL, side * SIDE], [HOOD, side * SIDE], '#', side < 0 ? mix(PAINT, 0xffffff, 0.2) : PAINT); // prettier-ignore
    for (const axle of AXLES) line([axle - 0.75, side * TRACK], [axle + 0.75, side * TRACK], 'O', STEEL); // prettier-ignore
  }
  crew(stage, pose, DRIVER, -0.8, 0xf4ecd8, 0xffd070);
  stage.mark(...placeOn(pose, DRIVER + 0.5, -0.8), 'o', STEEL);
  for (let n = 0; n < taken; n++) rider(stage, pose, own * SEATS + n, ...seatOf(n));
  for (const side of [-1, 1]) {
    const [x, y] = placeOn(pose, length / 2 - 0.3, side * LAMPS);
    stage.mark(x, y, '@', LAMP, On.lit);
    stage.glow(x, y, 3.2 * pose.size, LAMP, 0.4);
  }
}

/** How much larger it is drawn than other traffic: that would leave no room for its benches. */
const ROOMIER = 1.5;
/** As wheels.ts `VEHICLES` has them: on its way with every place taken. */
export const COACHES: Readonly<
  Record<
    SceneCoach,
    {
      length: number;
      width: number;
      draw: (stage: Stage, pose: Pose, own: number) => void;
      smokes?: true;
    }
  >
> = {
  'open-bus': {
    length: OPEN_BUS.length * ROOMIER,
    width: OPEN_BUS.width * ROOMIER,
    draw: (stage, pose, own) => openBus(stage, { ...pose, size: pose.size * ROOMIER }, own, SEATS),
  },
};
