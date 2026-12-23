/**
 * What drives in a scene, seen from above, worked out for every character it covers (crafts.ts
 * `carve`). All are drawn as many times larger as it takes to tell them apart, and a little too
 * broad, as the people of a scene are.
 */
import type { SceneVehicle } from '@atlas/shared';
import { beast } from './beasts';
import { carve, crew, placeOn, type Dot, type Pose } from './crafts';
import { clamp, dimmed, mix, On, type Ink, type Stage } from './stage';

type Vehicle = {
  /** As drawn, m, before it is made larger. */
  length: number;
  width: number;
  draw: (stage: Stage, pose: Pose, own: number, gone: number, drives: boolean) => void;
  /** A diesel engine leaves smoke behind it. */
  smokes?: true;
};

const GLASS = 0x7fd0ff,
  CHROME = 0xdfe6f0,
  LAMP = 0xfff6cc,
  TAIL = 0xff4a36;

const pick = <T>(stage: Stage, own: number, tag: number, list: readonly T[]) =>
  list[Math.floor(stage.dice(own, tag) * list.length)]!;
/** Where in a pattern that repeats every `every` m a place is, 0-1. */
const beatOf = (u: number, every: number) => ((((u + 64) % every) + every) % every) / every;

/** Two lamps ahead and two behind. */
function lamps(stage: Stage, pose: Pose, length: number, width: number, drives: boolean) {
  for (const side of [-1, 1]) {
    const v = side * width * 0.32;
    stage.mark(...placeOn(pose, length / 2 - 0.25, v), '*', LAMP, On.lit);
    stage.mark(...placeOn(pose, 0.25 - length / 2, v), '=', drives ? dimmed(TAIL, 0.25) : TAIL);
  }
}

/** A plain body: `at` for what is on it, by how far along from its tail, 0-1, and off its middle. */
const body =
  (
    length: number,
    width: number,
    at: (s: number, off: number, u: number, paint: Ink) => Dot,
    paints: readonly Ink[],
    more?: (stage: Stage, pose: Pose, own: number) => void,
  ): Vehicle['draw'] =>
  (stage, pose, own, _gone, drives) => {
    carve(stage, pose, [length + 0.9, width + 1.1], () => [' ', 0]);
    const paint = pick(stage, own, 5, paints);
    carve(stage, pose, [length, width], (u, v) =>
      at(u / length + 0.5, (2 * Math.abs(v)) / width, u, paint),
    );
    more?.(stage, pose, own);
    lamps(stage, pose, length, width, drives);
  };

/** Red and blue in turn, and their light on the ground. */
function beacon(stage: Stage, pose: Pose, u: number, own: number) {
  const red = stage.beat(3, own / 7) & 1;
  for (const side of [-1, 1])
    stage.mark(...placeOn(pose, u, side * 0.75), '@', (side > 0) === !!red ? 0xff3a30 : 0x4a8cff, On.lit); // prettier-ignore
  stage.glow(...placeOn(pose, u, 0), 13 * pose.size, red ? 0xff3022 : 0x2a6cff, 0.6);
}

const CAR = [5, 3] as const,
  BUS = [10, 3.3] as const,
  JEEPNEY = [7.6, 3.3] as const,
  TRUCK = [8, 3.3] as const,
  FIRETRUCK = [9, 3.4] as const,
  HEARSE = [6, 2.9] as const;

/** A hood, a windshield, a roof and a trunk. */
const sedan = (s: number, off: number, _u: number, paint: Ink): Dot =>
  s > 0.58 && s < 0.74 ? ['H', GLASS]
  : s > 0.14 && s < 0.26 ? ['=', GLASS]
  : [off < 0.7 && s < 0.6 ? '#' : '%', paint]; // prettier-ignore

/** A cab in front of what it carries. */
const cab = (s: number, paint: Ink): Dot => (s > 0.86 && s < 0.94 ? ['H', GLASS] : ['#', paint]);

const JEEPNEYS = [0xf0503c, 0x4d8df0, 0xffc83a, 0x4fbf6a, 0xf08fd0, 0xff8a2a];

/** Rims of a wheel seen edge-on, and spokes that turn as it goes. */
const wheel = (u: number, gone: number, ink: Ink): Dot => [beatOf(u - gone, 1.3) < 0.5 ? 'O' : '0', ink]; // prettier-ignore

/** How long a cart is with what draws it, and its own middle and the animal's, m from the middle of both. */
const CART = { length: 14.4, box: -4.7, animal: 1.8 };
/** The animal between the shafts of a cart, which it leans into; the same as any in the scene. */
function drawn(
  stage: Stage,
  pose: Pose,
  of: 'carabao' | 'horse',
  own: number,
  gone: number,
  drives: boolean,
  shafts: Ink,
) {
  // prettier-ignore
  for (const side of [-1, 1])
    stage.line(placeOn(pose, CART.box + 1.5, side * 0.7), placeOn(pose, CART.animal, side * 0.7), shafts); // prettier-ignore
  const stride = Math.floor(gone / (stage.wide * (of === 'horse' ? 2 : 1.3))) & 3;
  beast(stage, of, own, ...placeOn(pose, CART.animal, 0), pose.angle, drives ? (stride as 0) : 'stands'); // prettier-ignore
}

/** A carabao before a cart with two high wheels, heaped with straw, and whoever drives it. */
function carabaoCart(stage: Stage, pose: Pose, own: number, gone: number, drives: boolean) {
  drawn(stage, pose, 'carabao', own, gone, drives, 0xd2a35e);
  const [x, y] = placeOn(pose, CART.box, 0);
  const box = { ...pose, x, y };
  carve(stage, box, [5.6, 5.4], () => [' ', 0]);
  carve(stage, box, [4.6, 4.6], (u, v) => {
    const off = Math.abs(v);
    if (off > 1.2) return Math.abs(u) > 1.6 ? undefined : wheel(u, gone / pose.size, 0xffc878);
    if (off > 0.9 || Math.abs(u) > 2) return ['#', 0xb07c42];
    const sheaf = stage.dice(Math.round(u * 2 + 9) * 8 + Math.round(v * 2 + 9), 6);
    return [sheaf < 0.5 ? '%' : '&', 0xf0d67e];
  });
  crew(stage, pose, CART.box + 1.7, 0, own & 1 ? 0xd9603f : 0xf2f2f2, 0xf5d978);
}

/** The lacquer of a carriage, and its hood of leather or of painted canvas. */
const LACQUERS: readonly Ink[] = [0xd8482f, 0x3aa67a, 0xe0a03c, 0x5a8ad8];
const HOODS: readonly Ink[] = [0x9a8274, 0xd8cba8, 0x7f889c];

/**
 * A horse before a light carriage: two high wheels, a hood over whoever rides in it, and the driver
 * on a bench in front of that.
 */
function horseCart(stage: Stage, pose: Pose, own: number, gone: number, drives: boolean) {
  const lacquer = pick(stage, own, 11, LACQUERS);
  const hood = pick(stage, own, 12, HOODS);
  drawn(stage, pose, 'horse', own, gone, drives, mix(lacquer, 0xffe0b0, 0.4));
  const [x, y] = placeOn(pose, CART.box, 0);
  const box = { ...pose, x, y };
  carve(stage, box, [5, 5.4], () => [' ', 0]);
  carve(stage, box, [4.4, 4.6], (u, v) => {
    const off = Math.abs(v);
    if (off > 1.2) return Math.abs(u) > 1.5 ? undefined : wheel(u, gone / pose.size, mix(lacquer, 0xffe090, 0.5)); // prettier-ignore
    // Folds across the hood, its ridge in the light, and the painted rim in front.
    if (u > 1) return ['=', lacquer];
    return [beatOf(u, 1.2) < 0.45 ? '%' : '#', mix(hood, 0xffffff, clamp(0.3 - off * 0.24))];
  });
  crew(stage, pose, CART.box + 2.2, 0, own & 1 ? 0xf2f2f2 : 0x7fb0e0, 0xf5d978);
}

export const VEHICLES: Readonly<Record<SceneVehicle, Vehicle>> = {
  car: {
    length: CAR[0],
    width: CAR[1],
    draw: body(...CAR, sedan, [0xf0f0f0, 0xe0503c, 0x5f9ae0, 0xc9d0da, 0xf2d24a, 0x8fa0b8]),
  },
  bus: {
    length: BUS[0],
    width: BUS[1],
    smokes: true,
    draw: body(
      ...BUS,
      (s, off, u, paint) => {
        if (s > 0.86 && s < 0.95) return ['H', GLASS];
        if (off > 0.72) return beatOf(u, 1.9) < 0.6 && s < 0.9 ? ['o', GLASS] : ['#', paint];
        // Air conditioners on its roof.
        if (off < 0.4 && Math.abs(Math.abs(u) - 2) < 0.7) return ['%', 0x9aa4b4];
        return ['#', mix(paint, 0xffffff, 0.45)];
      },
      [0xe0503c, 0x4d8df0, 0x3fae6a, 0xf2c23a, 0xe8ecf2],
    ),
  },
  jeepney: {
    length: JEEPNEY[0],
    width: JEEPNEY[1],
    smokes: true,
    draw: body(
      ...JEEPNEY,
      (s, off, u, paint) => {
        if (s > 0.82) return ['=', CHROME];
        if (s > 0.72) return ['H', GLASS];
        if (off > 0.62) return beatOf(u, 1.6) < 0.5 ? ['#', paint] : ['#', 0xffd84a];
        return beatOf(u, 1.7) < 0.35 ? ['=', 0xa9b2c0] : ['#', CHROME];
      },
      JEEPNEYS,
    ),
  },
  'army-truck': {
    length: TRUCK[0],
    width: TRUCK[1],
    smokes: true,
    // Canvas over hoops, the ridge in the light.
    draw: body(
      ...TRUCK,
      (s, off, u, paint) => {
        if (s > 0.7) return cab(s, paint);
        if (s > 0.66) return ['=', dimmed(paint, 0.5)];
        const hoop = beatOf(u, 1.5) < 0.35;
        return [hoop ? '%' : '#', mix(hoop ? 0x7f8a4e : 0x5f6a38, 0xd5d8a0, clamp(0.75 - off) * 0.6)]; // prettier-ignore
      },
      [0x8a9a55],
    ),
  },
  firetruck: {
    length: FIRETRUCK[0],
    width: FIRETRUCK[1],
    smokes: true,
    draw: body(
      ...FIRETRUCK,
      (s, off, u, paint) => {
        if (s > 0.74) return cab(s, paint);
        // A ladder lies along it, over the lockers.
        if (off < 0.42) return beatOf(u, 1) < 0.5 ? ['H', 0xf5f0e0] : ['=', 0xd8dce4];
        return off > 0.75 && beatOf(u, 2) < 0.3 ? ['=', 0xf5f0e0] : ['#', paint];
      },
      [0xff3b2a],
      (stage, pose, own) => beacon(stage, pose, FIRETRUCK[0] * 0.27, own),
    ),
  },
  hearse: {
    length: HEARSE[0],
    width: HEARSE[1],
    draw: body(
      ...HEARSE,
      (s, off, u, paint) => {
        if (s > 0.66 && s < 0.77) return ['H', 0x9fb6cc];
        // Flowers down the middle of its long roof.
        if (s < 0.62 && s > 0.08 && off < 0.4) return [beatOf(u, 1.4) < 0.5 ? '@' : '*', beatOf(u, 2.8) < 0.5 ? 0xffffff : 0xfff0a8]; // prettier-ignore
        return [off > 0.7 && s < 0.62 ? '=' : '#', off > 0.7 && s < 0.62 ? 0x9aa6ba : paint];
      },
      [0x5a6272],
    ),
  },
  'carabao-cart': { length: CART.length, width: 4.8, draw: carabaoCart },
  'horse-cart': { length: CART.length, width: 4.8, draw: horseCart },
};
/** How broad most of them are, m, and as how many characters that is drawn at least. */
export const LANE = { width: 3.2, least: 4.2 };
