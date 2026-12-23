import { expect, it } from 'vitest';
import { marksAt } from '../touch/testing';
import { drawDip, Shoal, SHOAL, type Light } from './lamp-fish';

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

it('swims round the lamp, all the same way, and nobody jumps or runs into another', () => {
  for (const seed of [1, 2, 3]) {
    const shoal = new Shoal(seed, 0, true);
    expect(shoal.count).toBeGreaterThanOrEqual(SHOAL.count[0]);
    expect(shoal.count).toBeLessThanOrEqual(SHOAL.count[1]);
    expect(shoal.about).toHaveLength(shoal.count);
    const steps = play(shoal, 0, 40);
    const turned = Array<number>(shoal.count).fill(0);
    let furthest = 0;
    steps.slice(1).forEach((now, i) =>
      now.forEach((at, fish) => {
        const was = steps[i]![fish]!;
        furthest = Math.max(furthest, Math.hypot(at.x - was.x, at.y - was.y));
        const [a, b] = [Math.atan2(was.y, was.x), Math.atan2(at.y, at.x)];
        turned[fish]! += Math.atan2(Math.sin(b - a), Math.cos(b - a));
      }),
    );
    expect(furthest).toBeLessThan((SHOAL.dart + 0.5) * DT);
    // Once round in that time at the least, or nearly.
    for (const turn of turned) expect(turn * shoal.sense).toBeGreaterThan(5);
    const out = steps.at(-1)!.map(far);
    expect(Math.max(...out)).toBeLessThan(SHOAL.dark);
    expect(Math.max(...out) - Math.min(...out)).toBeGreaterThan(1);
    // On top of each other they would be one blot.
    const crowded = steps.filter((now) =>
      now.some((a, i) => now.some((b, k) => k < i && Math.hypot(a.x - b.x, a.y - b.y) < 0.5)),
    );
    expect(crowded.length).toBeLessThan(steps.length * 0.05);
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
    return mean(steps.map((now) => +now.some(({ x, y }) => Math.hypot(x - 2, y) < 0.7)));
  };
  expect(near(undefined)).toBeGreaterThan(0.1);
  expect(near({ x: 2, y: 0 })).toBe(0);
  expect(near({ x: 9, y: 0 })).toBe(near(undefined));
});

const nowhere = () => [0, 0] as const;
it('is all of a fish close up, then its head and back, and nothing from afar', () => {
  const shoal = new Shoal(3, 0, true);
  play(shoal, 0, 5);
  const marks = (wide: number, tall = wide * 1.7) =>
    shoal.touches(5, wide, nowhere).map((touch) => marksAt([touch], 0, { wide, tall }));
  const sizes = [0.29, 0.51, 1].map((wide) => {
    const all = marks(wide);
    for (const fish of all) {
      // From above, like the river's own: `~0>`, whichever way it swims.
      expect('<>^v').toContain([...fish].find(({ glyph }) => '<>^v'.includes(glyph))?.glyph);
      expect(fish.some(({ glyph }) => glyph === '0')).toBe(true);
    }
    return [all.length, Math.max(...all.map(({ length }) => length))];
  });
  const [close, near, further] = sizes as [number, number][];
  expect(close).toEqual([shoal.count, 3]);
  expect(near![1]).toBe(2);
  expect(further![1]).toBe(2);
  // From afar there is only room for some of them round the lamp.
  expect(further![0]).toBeLessThan(shoal.count);
  expect(marks(1.2)).toHaveLength(0);
  for (const { layer, glides, under } of shoal.touches(5, 0.5, nowhere))
    expect([layer, glides, under]).toEqual(['water', true, true]);
});

it('swims round the lamp with room for it at any zoom, wherever it is shown', () => {
  const shoal = new Shoal(3, 0, true);
  for (const wide of [0.29, 0.51, 0.72, 1, 1.1])
    for (const { at } of shoal.touches(0, wide, ({ x, y }) => [x, y]))
      expect(Math.hypot(...at) / wide).toBeGreaterThan(3);
});

it('flashes now and then close to the lamp, and holds still in between', () => {
  const shoal = new Shoal(3, 0, true);
  const [FPS, seconds] = [30, 30];
  let [flashes, changes] = [0, 0];
  let last: string[] = [];
  for (let i = 0; i < seconds * FPS; i++) {
    const clock = 70_000 + i / FPS;
    play(shoal, clock - DT, DT);
    const looks = shoal.touches(clock, 0.36, nowhere).map((touch) => {
      const marks = marksAt([touch], 0, { wide: 0.36, tall: 0.6 });
      return marks.map(({ glyph, color }) => (color === 0xffffff ? '!' : '') + glyph).join('');
    });
    const white = looks.filter((look) => look.includes('!')).length;
    expect(white).toBeLessThan(shoal.count / 2);
    flashes += +(white > 0);
    changes += looks.filter((look, fish) => look !== last[fish]).length;
    last = looks;
  }
  expect(flashes).toBeGreaterThan(0.05 * seconds * FPS);
  expect(flashes).toBeLessThan(0.6 * seconds * FPS);
  // Its tail beats a few times a second, however long the clock has run.
  expect(changes / shoal.count / seconds).toBeLessThan(9);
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
