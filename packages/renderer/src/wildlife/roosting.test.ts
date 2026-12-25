import { expect, it } from 'vitest';
import { placeAt } from './frog-testing';
import { ACACIA, grown, MANGO, played, viewOf } from './orchard-testing';
import { flocking, Roosting, ROOSTING } from './roosting';

const old = grown([0, 0, 14, ACACIA]);
const dusk = { roosts: true, sunAltitude: 0, minutes: 17.6 * 60, size: [260, 260] } satisfies Parameters<typeof viewOf>[2]; // prettier-ignore
const away = (one: { x: number; y: number }) => Math.hypot(one.x, one.y);

it('brings them in at dusk, sends them off at dawn, and has none by day or at night', () => {
  expect(flocking(0, 17.6 * 60)).toEqual({ comes: 1, goes: 0 });
  expect(flocking(-1, 5.8 * 60)).toEqual({ comes: 0, goes: 1 });
  for (const minutes of [11 * 60, 14 * 60]) expect(flocking(50, minutes)).toEqual({ comes: 0, goes: 0 }); // prettier-ignore
  expect(flocking(-30, 21 * 60)).toEqual({ comes: 0, goes: 0 });
});

it('has them wheel round an old giant and drop into it, by the hundred in a few minutes', () => {
  const them = new Roosting();
  const scene = viewOf(old, 0.2, dusk);
  const { frames, last, cues } = played(them, scene, 20);
  const flying = last.marks.filter((one) => away(one) > 14.5);
  expect(flying.length).toBeGreaterThan(10);
  expect(flying.filter((one) => away(one) < 30).length).toBeGreaterThan(5);
  for (const wild of frames) expect(wild.marks.length).toBeLessThanOrEqual(ROOSTING.most + ROOSTING.perched); // prettier-ignore
  expect(last.seen).toEqual(['roost']);
  expect(cues.filter(({ kind }) => kind === 'roost').length).toBeGreaterThan(5);
  expect(them.swarms[0]!.birds).toBeGreaterThan(5);
});

it('lets nobody jump from one place to another', () => {
  const { frames } = played(new Roosting(), viewOf(old, 0.2, dusk), 12);
  for (const [i, wild] of frames.entries()) {
    const was = i ? frames[i - 1]!.marks : [];
    if (!was.length) continue;
    for (const one of wild.marks) {
      // They come into sight from far off.
      if (away(one) > 75) continue;
      const step = Math.min(...was.map(({ x, y }) => Math.hypot(x - one.x, y - one.y)));
      expect(step).toBeLessThan(1);
    }
  }
});

it('leaves only those in the crown once all are home, and sends some up when it is clicked', () => {
  const them = new Roosting();
  const night = viewOf(old, 0.2, { ...dusk, sunAltitude: -6.6 });
  const settled = played(them, night, 4).last.marks;
  expect(settled.length).toBeGreaterThan(3);
  expect(settled.every((one) => away(one) < 14.5)).toBe(true);
  them.poke(placeAt(60, 0));
  expect(played(them, night, 1, 4).cues.some(({ kind }) => kind === 'startle')).toBe(false);
  them.poke(placeAt(3, 2));
  const { cues, last } = played(them, night, 2, 5);
  expect(cues.filter(({ kind }) => kind === 'startle')).toHaveLength(1);
  expect(last.marks.filter((one) => away(one) > 14.5).length).toBeGreaterThan(10);
  // A click made while they were not there, as in a past year, is forgotten.
  const later = new Roosting();
  later.poke(placeAt(3, 2));
  later.clear();
  expect(played(later, night, 1).cues.some(({ kind }) => kind === 'startle')).toBe(false);
  // They come down again by and by.
  const after = played(them, night, 45, 7).last.marks;
  expect(after.every((one) => away(one) < 14.5)).toBe(true);
});

it('is of old giants only, and of cities where it is so', () => {
  const none = (scene: Parameters<typeof played>[1]) =>
    expect(played(new Roosting(), scene, 3).frames.every(({ touches }) => !touches)).toBe(true);
  none(viewOf(old, 0.2, { ...dusk, roosts: false }));
  none(viewOf(grown([0, 0, 14, MANGO]), 0.2, dusk));
  none(viewOf(old, 0.2, { ...dusk, sunAltitude: 40, minutes: 720 }));
  none(viewOf(old, 0.2, { ...dusk, rain: 0.8 }));
  none(viewOf(old, 0.2, { ...dusk, wide: 2.5 }));
});

it('lets each beat its wings in its own time', () => {
  const { frames } = played(new Roosting(), viewOf(old, 0.2, dusk), 6);
  // How many wings are spread changes little from frame to frame, as they don't beat in step.
  const spread = frames.slice(60).map(({ marks }) => marks.filter(({ glyph }) => '-|/\\'.includes(glyph)).length); // prettier-ignore
  const mean = spread.reduce((sum, one) => sum + one, 0) / spread.length;
  expect(mean).toBeGreaterThan(10);
  expect(Math.min(...spread)).toBeGreaterThan(0.5 * mean);
});

it('asks for faster frames only while one of them is on the wing', () => {
  const them = new Roosting();
  const scene = viewOf(old, 0.2, dusk);
  expect(played(them, scene, 5).last.fastest).toBe(ROOSTING.fastest);
  const late = played(them, { ...scene, sunAltitude: -6.8, minutes: 18.2 * 60 }, 60, 5).last;
  expect(late.marks.length).toBeGreaterThan(3);
  expect(late.fastest).toBeUndefined();
});
