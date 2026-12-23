import { describe, expect, it } from 'vitest';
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
  it('is what the clock says for whoever comes back after a while', () => {
    const waters = new Waters(anchor, undefined);
    run(waters, storm, 1);
    waters.step(3600, dry);
    expect(waters.flood).toBeUndefined();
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
