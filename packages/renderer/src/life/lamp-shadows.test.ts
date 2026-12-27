import { expect, it } from 'vitest';
import {
  darkOf,
  fallOf,
  LAMP_SHADE,
  rayTo,
  RULE,
  shadesOf,
  type Light,
  type Ray,
} from './lamp-shadows';

const lamp = (over: Partial<Light> = {}): Light => ({
  ...{
    x: 0,
    y: 0,
    wayX: 0,
    wayY: 0,
    half: 0,
    reach: 16,
    high: LAMP_SHADE.high.lamp,
    up: 8,
    bright: 1,
  },
  ...{ widens: 0, both: false, wash: false, inside: false, carried: false, soft: false },
  ...over,
});
const ray = (light: Light, x: number, y: number) =>
  rayTo(light, x, y, { light: 0, fromX: 0, fromY: 0, far: 0 } satisfies Ray);
const TALL = 1.6;
type Shade = { east: number; south: number; there: number; light: number; of: Light | undefined };
function shades(x: number, y: number, lights: Light[], moon?: Parameters<typeof shadesOf>[5]) {
  const all: Shade[] = [];
  shadesOf(x, y, TALL, lights, lights.length, moon, (east, south, there, of, { light }) =>
    all.push({ east, south, there, light, of }),
  );
  return all;
}

it('falls away from the lamp, and turns and stretches as somebody walks past it', () => {
  const walk = [-6, -3, -1, 1, 3, 6].map((x) => shades(x, 2, [lamp()])[0]!);
  const long = walk.map(({ east, south }) => Math.hypot(east, south));
  walk.forEach(({ east, south }, i) => {
    expect(Math.sign(east)).toBe(i < 3 ? -1 : 1);
    expect(south).toBeGreaterThan(0);
  });
  expect(long[0]).toBeGreaterThan(long[1]!);
  expect(long[1]).toBeGreaterThan(long[2]!);
  expect(long[5]).toBeCloseTo(long[0]!);
});

it('is never longer than it may be', () => {
  expect(fallOf(100, 4, TALL)).toBe(LAMP_SHADE.ratio);
  expect(fallOf(100, 4, 5) * 5).toBeCloseTo(LAMP_SHADE.longest);
  expect(fallOf(0, 4, TALL)).toBe(0);
});

it('is as dark as the share of the light that it keeps off', () => {
  expect(darkOf(1, 1)).toBe(1);
  // Between two equal lamps, beside a brighter one, and beside many.
  expect(darkOf(0.8, 1.6)).toBeGreaterThan(0.2);
  expect(darkOf(0.8, 1.6)).toBeLessThan(0.85);
  expect(darkOf(0.2, 1.2)).toBeLessThan(0.2);
  expect(darkOf(0.05, 1)).toBe(0);
  // Where hardly any of its own light comes there is none to keep off.
  expect(darkOf(RULE.from[0], RULE.from[0])).toBe(0);
});

it('is gone where the light ends', () => {
  const light = [3, 9, 14].map((x) => shades(x, 0, [lamp()])[0]?.light ?? 0);
  expect(light[0]).toBeGreaterThan(0.6);
  expect(light[1]).toBeLessThan(light[0]!);
  expect(light[2]).toBeLessThan(light[1]!);
  expect(shades(17, 0, [lamp()])).toEqual([]);
});

it('gives one for each lamp near, and for the brightest at most', () => {
  const [left, right] = [lamp({ x: -4 }), lamp({ x: 4 })];
  const two = shades(0, 0, [left, right]);
  expect(two.map(({ of }) => of)).toEqual([left, right]);
  expect(two[0]!.east).toBeCloseTo(-two[1]!.east);
  const many = [0.3, 0.9, 0.5, 1, 0.7].map((bright, i) => lamp({ x: 3, y: i - 2, bright }));
  const kept = shades(0, 0, many).map(({ of }) => of!.bright);
  expect(kept).toEqual([1, 0.9, 0.7].slice(0, LAMP_SHADE.each));
});

it('fades the last one as the next light gets as bright, so that none jumps from one to the other', () => {
  const four = (bright: number) =>
    shades(0, 0, [0.95, 0.9, 0.7, bright].map((bright, i) => lamp({ x: 3, y: i - 2, bright }))); // prettier-ignore
  expect(four(0.2)[2]!.there).toBe(1);
  expect(four(0.6)[2]!.there).toBeLessThan(1);
  expect(four(0.69)).toHaveLength(2);
});

it('is not of a bulb whoever carries it, nor of the light that is everywhere, or where others outshine it', () => {
  const bulb = lamp({ carried: true });
  expect(shades(0.5, 0, [bulb])).toEqual([]);
  expect(shades(3, 0, [bulb])).toHaveLength(1);
  const flood = lamp({ y: 5, soft: true });
  expect(shades(3, 0, [lamp(), flood]).map(({ of }) => of)).toEqual([lamp()]);
  const bright = [1, 2, 3].map((x) => lamp({ x, y: 1, bright: 1.5 }));
  expect(shades(3, 0, [...bright, lamp({ x: -9, soft: false, bright: 0.4 })])).toHaveLength(3);
  expect(shades(3, 0, [lamp({ x: -6, bright: 0.2 }), { ...flood, y: 1, bright: 2 }])).toEqual([]);
});

it('knows which way a light shines, and how wide it is', () => {
  const screen = lamp({ wayY: 1, half: 5, wash: true });
  expect(ray(screen, 0, -3).light).toBe(0);
  // From the part of it that is right behind them.
  expect(ray(screen, 4, 3)).toMatchObject({ fromX: 4, fromY: 0, far: 3 });
  expect(shades(4, 3, [screen])[0]).toMatchObject({ east: 0, of: screen });
  const beam = lamp({ wayX: 1, widens: 0.2, reach: 30 });
  expect(ray(beam, 10, 0).light).toBeGreaterThan(0);
  expect(ray(beam, 10, 5).light).toBe(0);
  expect(ray(beam, -10, 0).light).toBe(0);
  expect(ray({ ...beam, both: true }, -10, 0).light).toBeGreaterThan(0);
});

it('has the moon’s too, which each place then loses to the lamps there', () => {
  const moon = { east: 1, south: 0.5, dark: 0.7 };
  expect(shades(0, 0, [], moon)).toMatchObject([
    { east: 1, south: 0.5, there: 0.7, of: undefined },
  ]);
  expect(shades(2, 0, [lamp()], moon).map(({ of }) => !!of)).toEqual([true, false]);
});
