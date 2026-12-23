import { expect, it } from 'vitest';
import type { LiveTouch } from '../touch/touches';
import { marksAt } from '../touch/testing';
import { drawDip, drawGlints, drawLamp, moths, Shoal, SHOAL, type Light } from './lamp-fish';

const DT = 0.05;
/** Plays so many seconds from `clock`, and returns where everyone that can be seen is, step by step. */
function play(shoal: Shoal, clock: number, seconds: number, over: Partial<Light> = {}) {
  return Array.from({ length: Math.round(seconds / DT) }, (_, i) => {
    shoal.step({
      ...{ clock: clock + (i + 1) * DT, dt: DT, stays: true, cursor: undefined, wet: () => true },
      ...over,
    });
    return shoal.about.map(({ x, y }) => ({ x, y }));
  });
}
const far = ({ x, y }: { x: number; y: number }) => Math.hypot(x, y);
const mean = (all: readonly number[]) => all.reduce((a, b) => a + b, 0) / all.length;

it('goes round the lamp both ways, at different distances, and nobody jumps', () => {
  for (const seed of [1, 2, 3]) {
    const shoal = new Shoal(seed, 0, true);
    expect(shoal.count).toBeGreaterThanOrEqual(SHOAL.count[0]);
    expect(shoal.count).toBeLessThanOrEqual(SHOAL.count[1]);
    expect(shoal.about).toHaveLength(shoal.count);
    const steps = play(shoal, 0, 30);
    const turned = Array<number>(shoal.count).fill(0);
    steps.slice(1).forEach((now, i) =>
      now.forEach((at, fish) => {
        const was = steps[i]![fish]!;
        expect(Math.hypot(at.x - was.x, at.y - was.y)).toBeLessThan((SHOAL.dart + 0.5) * DT);
        const [a, b] = [Math.atan2(was.y, was.x), Math.atan2(at.y, at.x)];
        turned[fish]! += Math.atan2(Math.sin(b - a), Math.cos(b - a));
      }),
    );
    expect(turned.filter((turn) => turn > 2).length).toBeGreaterThan(1);
    expect(turned.filter((turn) => turn < -2).length).toBeGreaterThan(1);
    const out = steps.at(-1)!.map(far);
    expect(Math.max(...out)).toBeLessThan(SHOAL.dark);
    expect(Math.max(...out) - Math.min(...out)).toBeGreaterThan(1);
  }
});

it('comes one by one to a lamp that is lit, and leaves when it goes out', () => {
  const shoal = new Shoal(5, 0, false, 1);
  expect(shoal.about).toHaveLength(0);
  const steps = play(shoal, 0, 25);
  let shown = 0;
  for (const now of steps) {
    expect(now.length - shown).toBeLessThan(3);
    // Out of the dark, not in the light.
    if (now.length > shown) expect(Math.max(...now.map(far))).toBeGreaterThan(SHOAL.dark - 0.5);
    shown = now.length;
  }
  expect(shown).toBe(shoal.count);
  play(shoal, 25, 25, { stays: false });
  expect(shoal.about).toHaveLength(0);
  play(shoal, 50, 25);
  expect(shoal.about).toHaveLength(shoal.count);
});

it('scatters from a click with a burst of rings, and is back within 10 s or so', () => {
  const shoal = new Shoal(9, 0, true);
  expect(shoal.scare(0, { x: 20, y: 0 })).toBe(false);
  expect(shoal.scared).toBe(false);
  expect(shoal.scare(0, { x: 0.5, y: 0.2 })).toBe(true);
  expect(shoal.scared).toBe(true);
  play(shoal, 0, 0.3);
  const place = ({ x, y }: { x: number; y: number }) => [x, y] as const;
  const rings = shoal.touches(0.3, 0.5, place).filter(({ glides }) => !glides);
  expect(rings).toHaveLength(shoal.count);
  play(shoal, 0.3, 2.7);
  expect(shoal.about).toHaveLength(0);
  expect(shoal.touches(3, 0.5, place)).toHaveLength(0);
  const back = play(shoal, 3, 12).map((now) => now.length);
  expect(back[20]).toBeLessThan(shoal.count / 2);
  expect(back.at(-1)).toBe(shoal.count);
});

it('slips aside from the cursor near the lamp, and minds none further off', () => {
  /** The share of the time that one of them is right there. */
  const near = (cursor: { x: number; y: number } | undefined) => {
    const shoal = new Shoal(4, 0, true);
    const steps = play(shoal, 0, 20, { cursor }).slice(60);
    return mean(steps.map((now) => +now.some(({ x, y }) => Math.hypot(x - 1.5, y) < 0.8)));
  };
  expect(near(undefined)).toBeGreaterThan(0.15);
  expect(near({ x: 1.5, y: 0 })).toBe(0);
  expect(near({ x: 9, y: 0 })).toBe(near(undefined));
});

it('is a head and a tail close up, a character further off, and nothing from afar', () => {
  const shoal = new Shoal(3, 0, true);
  play(shoal, 0, 5);
  const place = () => [0, 0] as const;
  const marks = (wide: number, tall = wide * 1.7) =>
    shoal.touches(5, wide, place).map((touch) => marksAt([touch], 0, { wide, tall }));
  for (const wide of [0.28, 0.51]) {
    const all = marks(wide);
    expect(all).toHaveLength(shoal.count);
    for (const fish of all) {
      expect(fish.length).toBeGreaterThan(1);
      expect(fish.length).toBeLessThan(4);
      expect('<>^v').toContain(fish[0]!.glyph);
      expect(fish.every(({ glows }) => glows)).toBe(true);
    }
  }
  const few = marks(1);
  expect(few.length).toBeLessThan(shoal.count);
  expect(few.every((fish) => fish.length === 1)).toBe(true);
  expect(marks(1.4)).toHaveLength(0);
  for (const { layer, glides, under } of shoal.touches(5, 0.5, place))
    expect([layer, glides, under]).toEqual(['water', true, true]);
});

it('lights the ripples, more of them the brighter it is, with moths round it close up', () => {
  const touch = (draw: LiveTouch['draw']): LiveTouch => ({
    ...{ id: 0, at: [0, 0], seconds: Infinity, age: 0, layer: 'water', draw: draw! },
  });
  const glints = (glow: number) =>
    mean(
      Array.from(
        { length: 40 },
        (_, i) =>
          marksAt([touch((pen) => drawGlints(pen, i * 0.37, glow, 6))], 0, { wide: 0.5 }).length,
      ),
    );
  expect(glints(1)).toBeGreaterThan(4);
  expect(glints(1)).toBeLessThan(14);
  expect(glints(0.1)).toBeLessThan(glints(1) / 2);
  const lamp = (glow: number) => marksAt([touch((pen) => drawLamp(pen, glow))], 0, { wide: 0.5 });
  expect(lamp(1)).toMatchObject([{ glyph: '*', across: 0, down: 0, glows: true }]);
  expect(lamp(0)).toMatchObject([{ glyph: 'o', glows: false }]);
  const place = ({ x, y }: { x: number; y: number }) => [x, y] as const;
  expect(moths(6, 0, 1, place)).toHaveLength(0);
  const some = moths(6, 0, 0.3, place);
  expect([2, 3]).toContain(some.length);
  for (let clock = 0; clock < 5; clock += 0.1)
    moths(6, clock, 0.3, place).forEach(({ at: [x, y] }, i) => {
      expect(Math.hypot(x, y)).toBeLessThan(1.7);
      const [wasX, wasY] = moths(6, clock - 0.02, 0.3, place)[i]!.at;
      expect(Math.hypot(x - wasX, y - wasY)).toBeLessThan(0.15);
    });
});

it('dips a hand net: a ring, and a fish that flashes in it', () => {
  const dip = (age: number) =>
    marksAt([{ at: [0, 0], seconds: 9, layer: 'water', draw: (pen) => drawDip(pen, age) }], 0, {
      wide: 0.3,
      tall: 0.5,
    }).map(({ glyph }) => glyph);
  expect(dip(0.4).length).toBeGreaterThan(5);
  const flashes = Array.from({ length: 30 }, (_, i) => dip(i * 0.08)).filter(
    (all) => all.at(-1) === '<' || all.at(-1) === '>',
  );
  expect(flashes.length).toBeGreaterThan(3);
  expect(dip(2.3)).toHaveLength(0);
});
