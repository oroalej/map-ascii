/**
 * What drives in a scene, seen from above, worked out for every character it covers (crafts.ts
 * `carve`). All are drawn as many times larger as it takes to tell them apart, and a little too
 * broad, as the people of a scene are.
 */
import type { SceneVehicle } from '@atlas/shared';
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

/** A carabao between the shafts of a cart with two high wheels, and whoever drives it. */
function carabaoCart(stage: Stage, pose: Pose, own: number, gone: number, drives: boolean) {
  carve(stage, pose, [10, 5.6], () => [' ', 0]);
  for (const side of [-1, 1])
    stage.line(placeOn(pose, -1, side * 0.95), placeOn(pose, 3, side * 0.95), 0xd2a35e);
  const [x, y] = placeOn(pose, -2.6, 0);
  carve(stage, { ...pose, x, y }, [3.8, 4.8], (u, v) => {
    const off = Math.abs(v);
    if (off > 1.5) {
      // Spokes that turn as it goes.
      if (Math.abs(u) > 1.4) return undefined;
      return [beatOf(u - gone / pose.size, 1.4) < 0.5 ? 'O' : '0', 0xffc878];
    }
    if (off > 1.1 || Math.abs(u) > 1.5) return ['#', 0xb07c42];
    const sheaf = stage.dice(Math.round(u * 2 + 9) * 8 + Math.round(v * 2 + 9), 6);
    return [sheaf < 0.5 ? '%' : '&', 0xf0d67e];
  });
  // It plods: its head swings a little with each step, and its horns sweep back.
  const sway = drives ? 0.22 * Math.sin((gone / pose.size) * 2.2) : 0;
  const neck = placeOn(pose, 2.2, 0);
  carve(
    stage,
    { ...pose, x: neck[0], y: neck[1] },
    [3.6, 2.3],
    (u, v) =>
    (u / 1.9) ** 2 + (v / 1.35) ** 2 < 1.1 ? [Math.abs(v) < 0.35 ? '%' : '#', 0x9aa2b4] : undefined, // prettier-ignore
  );
  for (const side of [-1, 1])
    stage.line(placeOn(pose, 4.1, side * 0.5 + sway), placeOn(pose, 3.3, side * 1.9 + sway), 0xf2ecd8); // prettier-ignore
  stage.mark(...placeOn(pose, 4.3, sway), '@', 0xb4bccc);
  crew(stage, pose, -1.1, 0, own & 1 ? 0xd9603f : 0xf2f2f2, 0xf5d978);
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
  'carabao-cart': { length: 9.6, width: 4.8, draw: carabaoCart },
};
/** How broad most of them are, m, and as how many characters that is drawn at least. */
export const LANE = { width: 3.2, least: 4.2 };
