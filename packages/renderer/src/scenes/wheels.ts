/**
 * What drives in a scene, seen from above and as large as it is: the map's own cars, buses and
 * trucks (life/vehicles.ts), and the carts of old, worked out for every character they cover
 * (crafts.ts `carve`).
 */
import type { SceneVehicle } from '@atlas/shared';
import type { CraftType } from '../life/vehicles';
import { beast } from './beasts';
import { carve, craft, crew, placeOn, seated, type Dot, type Pose } from './crafts';
import { clamp, mix, On, type Ink, type Stage } from './stage';

export type Vehicle = {
  /** m. */
  length: number;
  draw: (stage: Stage, pose: Pose, own: number, gone: number, drives: boolean) => void;
  /** A diesel engine leaves smoke behind it. */
  smokes?: true;
};

const pick = <T>(stage: Stage, own: number, tag: number, list: readonly T[]) =>
  list[Math.floor(stage.dice(own, tag) * list.length)]!;
/** Where in a pattern that repeats every `every` m a place is, 0-1. */
const beatOf = (u: number, every: number) => ((((u + 64) % every) + every) % every) / every;

/** What one of the map's vehicles looks like here: a paint, a second color, and what it carries. */
type Coat = readonly [paint: Ink, accent?: Ink, load?: Ink];
/** One of the map's own vehicles, of the plans that `looks` says (life/vehicle-plans.ts). */
const motor =
  (type: CraftType, coats: readonly Coat[], looks = [0]): Vehicle['draw'] =>
  (stage, pose, own) => {
    const [paint, accent = 0xe9dcb8, crown = 0x9a7a62] = pick(stage, own, 5, coats);
    craft(stage, type, pose, { paint, accent, crown }, { look: pick(stage, own, 6, looks) });
  };

/** The two lights on a fire engine's roof, m ahead of its middle, and how far they shine, m. */
const BEACON = 1.5,
  SHINES = 11;
const engine = motor('firetruck', [[0xff3b2a, 0xffd84a]]);
/** Red and blue in turn, and their light on the ground. */
function firetruck(stage: Stage, pose: Pose, own: number, gone: number, drives: boolean) {
  engine(stage, pose, own, gone, drives);
  const red = stage.beat(3, own / 7) & 1;
  for (const side of [-1, 1])
    stage.mark(...placeOn(pose, BEACON, side * 0.7), '@', side > 0 === !!red ? 0xff3a30 : 0x4a8cff, On.lit); // prettier-ignore
  stage.glow(...placeOn(pose, BEACON, 0), SHINES, red ? 0xff3022 : 0x2a6cff, 0.6);
}

/**
 * A cart with what draws it: how long both are, m, where the middle of each is, ahead of the middle
 * of both, and how large its box is; it has a wheel on either side of that.
 */
const CART = { length: 5.6, box: -1.5, animal: 1.5, long: 2.4, broad: 1.2, wheels: 1.9 };
/** Strides that take it so many m. */
const STRIDE = { carabao: 0.5, horse: 0.8 };
/** From how many m a character on it has no driver any more, and no wheels. */
const SMALL = 1;

/** The animal between the shafts of a cart, the cart as `at` has it, and whoever drives it. */
function cart(
  stage: Stage,
  pose: Pose,
  of: 'carabao' | 'horse',
  own: number,
  gone: number,
  drives: boolean,
  shafts: Ink,
  at: (u: number, v: number) => Dot,
  driver: readonly [shirt: Ink, hat: Ink],
) {
  const { box, animal, long, broad, wheels } = CART;
  for (const side of [-1, 1])
    stage.line(placeOn(pose, box + long / 2, side * 0.45), placeOn(pose, animal, side * 0.45), shafts); // prettier-ignore
  const step = Math.floor(gone / STRIDE[of]) & 3;
  beast(stage, of, own, ...placeOn(pose, animal, 0), pose.angle, drives ? (step as 0) : 'stands');
  const [x, y] = placeOn(pose, box, 0);
  const lies = seated(stage, { ...pose, x, y }, [long, wheels]);
  carve(stage, lies, [long + 0.6, wheels + 0.6], () => [' ', 0]);
  carve(stage, lies, [long, stage.wide < SMALL ? wheels : broad], (u, v) => {
    if (Math.abs(v) <= broad / 2) return at(u, v);
    // Seen on its rim a wheel is a line, and its spokes turn as it goes.
    return Math.abs(u) > 0.8 ? undefined : [beatOf(u - gone, 1) < 0.5 ? 'O' : '0', shafts];
  });
  if (stage.wide < SMALL) crew(stage, lies, long * 0.38, 0, ...driver);
}

/** Heaped with straw, a carabao before it. */
const carabaoCart: Vehicle['draw'] = (stage, pose, own, gone, drives) =>
  cart(
    stage,
    pose,
    'carabao',
    own,
    gone,
    drives,
    0xffc878,
    (u, v) => {
      const sheaf = stage.dice(Math.round(u * 2 + 9) * 8 + Math.round(v * 2 + 9), 6);
      return [sheaf < 0.5 ? '%' : '&', 0xf0d67e];
    },
    [own & 1 ? 0xd9603f : 0xf2f2f2, 0xf5d978],
  );

/** The lacquer of a carriage, and its hood of leather or of painted canvas. */
const LACQUERS: readonly Ink[] = [0xd8482f, 0x3aa67a, 0xe0a03c, 0x5a8ad8];
const HOODS: readonly Ink[] = [0x9a8274, 0xd8cba8, 0x7f889c];
/** A light carriage: a hood in folds over whoever rides in it, its ridge in the light. */
const horseCart: Vehicle['draw'] = (stage, pose, own, gone, drives) => {
  const lacquer = pick(stage, own, 11, LACQUERS);
  const hood = pick(stage, own, 12, HOODS);
  cart(
    stage,
    pose,
    'horse',
    own,
    gone,
    drives,
    mix(lacquer, 0xffe090, 0.5),
    (u, v) =>
      u > 0.6
        ? ['=', lacquer]
        : [beatOf(u, 1) < 0.5 ? '%' : '#', mix(hood, 0xffffff, clamp(0.3 - Math.abs(v) * 0.4))],
    [own & 1 ? 0xf2f2f2 : 0x7fb0e0, 0xf5d978],
  );
};

const JEEPNEYS: readonly Coat[] = [
  [0xdfe6f0, 0xf0503c],
  [0xdfe6f0, 0xffc83a],
  [0xf0503c, 0xffd84a],
  [0x4d8df0, 0xfff0d0],
  [0x4fbf6a, 0xffd84a],
  [0xff8a2a, 0xfff0d0],
];

export const VEHICLES: Readonly<Record<SceneVehicle, Vehicle>> = {
  car: {
    length: 4.4,
    draw: motor(
      'car',
      [[0xf0f0f0], [0xe0503c], [0x5f9ae0], [0xc9d0da], [0xf2d24a], [0x8fa0b8]],
      [0, 0, 2, 4],
    ),
  },
  bus: {
    length: 11,
    smokes: true,
    draw: motor('bus', [[0xe0503c], [0x4d8df0], [0x3fae6a], [0xf2c23a], [0xe8ecf2]]),
  },
  jeepney: { length: 7, smokes: true, draw: motor('jeepney', JEEPNEYS, [0, 1]) },
  // Its bed under canvas.
  'army-truck': { length: 7, smokes: true, draw: motor('truck', [[0x8a9a55, 0x8a9a55, 0x9aa468]], [1]) }, // prettier-ignore
  firetruck: { length: 9.5, smokes: true, draw: firetruck },
  // Its bed open, and heaped with white and yellow flowers.
  'flower-truck': { length: 7, draw: motor('truck', [[0x8a94a8, 0xffffff, 0xfff0a0]], [4]) },
  'carabao-cart': { length: CART.length, draw: carabaoCart },
  'horse-cart': { length: CART.length, draw: horseCart },
};
