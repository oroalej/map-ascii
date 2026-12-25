import { describe, expect, it } from 'vitest';
import { FLOOD, floodLevel } from '../life/flood';
import { skyAnchor } from '../life/sky';
import { Waters, type Rainfall } from './waters';

const anchor = skyAnchor([123.1, 13.5, 123.3, 13.7]);
const dry: Rainfall = { rain: 0, storm: false, ago: () => 0 };
const storm: Rainfall = { rain: 1, storm: true, ago: () => 0 };
const run = (waters: Waters, rainfall: Rainfall, seconds: number) => {
  for (let i = 0; i < seconds; i++) waters.step(1, rainfall);
  return waters.flood?.level ?? 0;
};

describe('the water in the low streets', () => {
  it('rises in a storm and is gone some minutes after it', () => {
    const waters = new Waters(anchor, undefined);
    expect(run(waters, dry, 5)).toBe(0);
    expect(run(waters, storm, 30)).toBe(0);
    expect(run(waters, storm, 130)).toBe(1);
    const half = run(waters, dry, 130);
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
    expect(run(waters, dry, 150)).toBe(0);
    expect(waters.flood).toBeUndefined();
  });
  it('stands already where the map is opened in a storm, or after a long shower', () => {
    expect(run(new Waters(anchor, undefined), storm, 1)).toBe(1);
    const after = { ...dry, ago: (s: number) => (s < 300 ? 1 : 0) };
    const level = run(new Waters(anchor, undefined), after, 1);
    expect(level).toBeGreaterThan(0.2);
    expect(level).toBeLessThan(0.6);
  });
  it('is hardly there after an ordinary shower', () => {
    const after = { ...dry, ago: (s: number) => (s < 240 ? 0.75 : 0) };
    expect(run(new Waters(anchor, undefined), after, 1)).toBeLessThan(0.1);
  });
  it('comes a third of the way in a downpour, however long it lasts', () => {
    const pours = { ...dry, rain: 1, ago: () => 1 };
    const level = run(new Waters(anchor, undefined), pours, 1);
    expect(level).toBeGreaterThan(0.3);
    expect(level).toBeLessThan(0.4);
    const waters = new Waters(anchor, undefined);
    expect(run(waters, { ...dry, rain: 1 }, 1200)).toBe(level);
    // What a storm has brought does not go down in it, nor does it rise.
    run(waters, storm, 160);
    expect(run(waters, pours, 60)).toBe(1);
  });
  it('is what the clock says for whoever comes back after a while', () => {
    const waters = new Waters(anchor, undefined);
    run(waters, storm, 1);
    waters.step(3600, dry);
    expect(waters.flood).toBeUndefined();
  });
  it('goes on from what it was after a shorter pause, though the clock knows of no storm', () => {
    const [waters, watched] = [new Waters(anchor, undefined), new Waters(anchor, undefined)];
    for (const one of [waters, watched]) run(one, storm, 1);
    waters.step(120, dry);
    run(watched, dry, 120);
    expect(waters.flood?.level).toBe(watched.flood!.level);
    expect(waters.mire!.age).toBeCloseTo(watched.mire!.age, -1);
    waters.step(300, dry);
    expect(waters.flood).toBeUndefined();
    expect(waters.mire!.peak).toBe(1);
  });
  it('leaves mud for some minutes, that new rain washes off', () => {
    const waters = new Waters(anchor, undefined);
    run(waters, storm, 1);
    expect(waters.mire).toEqual({ peak: 1, age: 0 });
    run(waters, dry, 270);
    expect(waters.flood).toBeUndefined();
    expect(waters.mire!.peak).toBe(1);
    // It counts from the first step down.
    expect(waters.mire!.age).toBeGreaterThan(260);
    // The shaders are told of it, though there is no water.
    const view = waters.view([2 ** 19 / 10, 2 ** 19 / 16, 0, 0], [100, 100])!;
    expect(view).toMatchObject({ level: 0, mire: waters.mire });
    run(waters, dry, 300);
    expect(waters.mire).toBeDefined();
    run(waters, dry, 200);
    expect(waters.mire).toBeUndefined();
    expect(waters.view([2 ** 19 / 10, 2 ** 19 / 16, 0, 0], [100, 100])).toBeUndefined();

    run(waters, storm, 160);
    run(waters, dry, 370);
    expect(waters.mire).toBeDefined();
    // A hard shower, too short for any water to stand.
    run(waters, { ...dry, rain: 1 }, 70);
    expect(waters.mire).toBeUndefined();
  });
  it('has mud where the water stood, once that has begun to go down', () => {
    const waters = new Waters(anchor, undefined);
    const places = Array.from({ length: 400 }, (_, i) => [123.15 + (i % 20) * 3e-4, 13.6 + Math.floor(i / 20) * 3e-4] as const); // prettier-ignore
    const muddy = (beside = false) => places.filter((at) => waters.muddy(...at, beside));
    run(waters, storm, 160);
    const stood = (deeper: number) => places.filter((at) => waters.depth(...at) > deeper);
    const [wet, deep] = [stood(0), stood(0.15)];
    expect(deep.length).toBeGreaterThan(20);
    expect(muddy()).toEqual([]);
    run(waters, dry, 270);
    // It lies longest where the water stood deep, and nowhere that it never came to.
    expect(muddy()).toEqual(expect.arrayContaining(deep));
    expect(wet).toEqual(expect.arrayContaining(muddy()));
    expect(muddy(true).length).toBeGreaterThan(0);
    expect(muddy(true).length).toBeLessThan(muddy().length);
    waters.clear();
    expect(muddy()).toEqual([]);
  });
  it('lies there for whoever opens the map a while after the rain', () => {
    const after = { ...dry, ago: (s: number) => (s > 400 && s < 1000 ? 1 : 0) };
    const waters = new Waters(anchor, undefined);
    expect(run(waters, after, 1)).toBe(0);
    expect(waters.mire!.peak).toBeCloseTo(floodLevel(FLOOD.shower));
    expect(waters.mire!.age).toBeGreaterThan(380);
    expect(waters.mire!.age).toBeLessThan(420);
  });
  it('tells only when it is another height', () => {
    const waters = new Waters(anchor, undefined);
    expect(waters.step(1, storm)).toBe(true);
    const { flood } = waters;
    expect(waters.step(1, storm)).toBe(false);
    expect(waters.flood).toBe(flood);
    waters.clear();
    expect(waters.flood).toBeUndefined();
    expect(waters.depth(123.2, 13.6)).toBe(0);
  });
});
