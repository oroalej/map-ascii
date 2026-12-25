import { describe, expect, it, vi } from 'vitest';
import { activityLevels } from './config';
import { LifeWorld, type LifeEnv } from './simulate';
import { HOUSES, Story, STREETS, VIEW, type Moment } from './testing/accident';
import { at, streetTile } from './testing/service';

const outOf = ({ vehicles }: Moment) => vehicles.filter(({ out }) => out);

describe('a city', () => {
  const EVERY = { every: [5, 9] as [number, number] };
  const [west, north] = at([VIEW[0], VIEW[1]]),
    [east, south] = at([VIEW[2], VIEW[3]]);
  const bounds: [number, number, number, number] = [west, south, east, north];
  /** A while there with its own traffic: all that anyone sees, second by second. */
  const day = (set: (world: LifeWorld) => void, env: LifeEnv, zoom = 18) => {
    const world = new LifeWorld();
    world.sync([streetTile(STREETS, undefined, undefined, HOUSES)]);
    world.updateView({ bounds, spawnMarginM: 12 });
    set(world);
    const frames: string[] = [];
    let narrow = 0;
    for (let i = 0; i < 60; i++) {
      world.step(0.1, undefined, zoom, bounds, undefined, env, 0.5);
      if (!i) world.crashSoon();
      narrow = Math.max(narrow, world.narrows.size);
      if (i % 10) continue;
      const agents = world.visible(zoom, activityLevels(1), at([390, 300]), undefined, bounds);
      frames.push(JSON.stringify(agents));
    }
    return { frames, narrow, busy: world.visible(zoom, activityLevels(1), at([390, 300])).length };
  };
  const NOON = { rain: 0, minutes: 720 };

  it.each([
    ['without accidents in its pack', undefined, { ...NOON, today: 20_000 }, 18],
    ['in another year', EVERY, NOON, 18],
    ['as months go by', EVERY, { ...NOON, today: 20_000, ahead: 30 }, 18],
    ['from farther away', EVERY, { ...NOON, today: 20_000 }, 16.9],
  ] as const)('is just as if there were no accidents at all %s', (_, config, env, zoom) => {
    const plain = day(() => {}, env, zoom),
      one = day((world) => world.setAccidents(config), env, zoom);
    expect(plain.busy).toBeGreaterThan(10);
    expect(one.frames).toEqual(plain.frames);
    expect(one.narrow).toBe(0);
  });

  it('is on its way to one otherwise', () => {
    const { narrow } = day((world) => world.setAccidents(EVERY), { ...NOON, today: 20_000 });
    expect(narrow).toBe(1);
  });

  it('has none while the fire trucks are out', () => {
    let out = true;
    const { narrow } = day(
      (world) => {
        world.setAccidents(EVERY);
        vi.spyOn(world.fire, 'busy', 'get').mockImplementation(() => out);
      },
      { ...NOON, today: 20_000 },
    );
    expect(narrow).toBe(0);
    // One that was on its way when the house caught fire is called off.
    const { t } = new Story();
    out = false;
    vi.spyOn(t.world.fire, 'busy', 'get').mockImplementation(() => out);
    for (let i = 0; i < 20; i++) t.step(0.1);
    expect(t.world.narrows.size).toBe(1);
    out = true;
    for (let i = 0; i < 20; i++) t.step(0.1);
    expect([t.world.narrows.size, t.scene()]).toEqual([0, undefined]);
  });
});

describe('an accident that ends at once', () => {
  /** What happens to it, and who had to do with it by then. */
  const ends: [string, (story: Story) => void][] = [
    ['as the city changes', ({ t }) => t.world.setAccidents(undefined)],
    ['as the year changes', ({ t }) => void delete t.env.today],
  ];
  it.each(ends)('leaves nothing behind %s', (_, end) => {
    const story = new Story(),
      { t } = story;
    story.until(({ since }) => (since ?? 0) > 8);
    const before = story.moments.at(-1)!;
    expect([outOf(before).length, before.state?.placed]).toEqual([2, true]);
    end(story);
    t.step(0.1);
    t.step(0.1);
    const now = story.until(() => true);
    expect(t.scene()).toBeUndefined();
    expect(t.world.narrows.size).toBe(0);
    for (const { narrows, detours } of t.lives())
      expect([narrows, detours]).toEqual([undefined, undefined]);
    // The two are gone, and whoever else was sent there only drives on.
    for (const { m } of outOf(before)) expect(now.vehicles.some((one) => one.m === m)).toBe(false);
    const still = new Set(now.vehicles.map(({ m }) => m));
    story.until(({ vehicles }) => {
      for (const { m, v } of vehicles) if (v > 1) still.delete(m);
      return !still.size;
    }, 40);
    for (let i = 0; i < 1200 && !t.world.service.idle; i++) t.step(0.1);
    expect(t.world.service.idle).toBe(true);
    expect(t.scene()).toBeUndefined();
  });

  it('is over once nobody has looked at it for a while, but not before', () => {
    const story = new Story(),
      { t } = story;
    story.until(({ since }) => (since ?? 0) > 5);
    t.look([1200, 150, 1640, 450]);
    for (let i = 0; i < 100; i++) t.step(0.1);
    expect(t.scene()).toBeDefined();
    t.look([170, 150, 610, 450]);
    t.step(0.1);
    t.look([1200, 150, 1640, 450]);
    for (let i = 0; i < 115; i++) t.step(0.1);
    expect(t.scene()).toBeDefined();
    for (let i = 0; i < 10; i++) t.step(0.1);
    expect(t.scene()).toBeUndefined();
    expect(t.world.narrows.size).toBe(0);
  });

  it('never begins, and is given up, while its two are only on their way', () => {
    const story = new Story(),
      { t } = story;
    const { service } = t.world;
    story.until(() => service.get('crash/0/lead/0')?.mover && service.get('crash/0/rear/0')?.mover);
    expect(t.world.narrows.size).toBe(1);
    // Zoomed out, that is.
    for (let i = 0; i < 2; i++) t.world.step(0.1, undefined, 16.5, undefined, undefined, t.env);
    expect(t.world.narrows.size).toBe(0);
    for (let i = 0; i < 600 && !service.idle; i++)
      t.world.step(0.1, undefined, 16.5, undefined, undefined, t.env);
    expect([service.idle, t.scene()]).toEqual([true, undefined]);
  });
});
