import { describe, expect, it } from 'vitest';
import type { VisibleAgent } from '../../life/simulate';
import { CROWD, fits, gather, lightOf, recall } from './crowd';
import { forget, restOf } from './known';
import { ids } from './list';

const STEP = 1 / 30;

/** One of a crowd, of whom others have so much from one frame to the next: whether they show, and how lit. */
function follow(id: number, lost: (at: number) => number, seconds: number, from = 1) {
  ids[0] = id;
  const all: { shows: boolean; light: number }[] = [];
  for (let i = 0; i < seconds / STEP; i++) {
    const time = from + i * STEP;
    gather(time);
    recall(0, time);
    const shows = fits(0, lost(i * STEP), false, time);
    all.push({ shows, light: lightOf(0, shows, time) });
    forget();
  }
  return all;
}

const changes = (all: { shows: boolean }[]) =>
  all.filter(({ shows }, i) => i && shows !== all[i - 1]!.shows).length;

describe('who of a crowd shows', () => {
  it('stays the same while others jostle them', () => {
    // Others have a little under and over what does for somebody who is new.
    const jostled = (at: number) => 0.5 + 0.15 * Math.sin(at * 20);
    expect(changes(follow(1, (at) => jostled(at) - 0.05, 5, 10))).toBe(0);
    // Whoever has no room at first may come once, and then stays.
    expect(changes(follow(2, jostled, 5, 20))).toBe(1);
  });

  it('comes and goes bit by bit, and not at once again', () => {
    const all = follow(3, (at) => (at > 1 && at < 1.1 ? 0.9 : 0), 3, 30);
    expect(changes(all)).toBe(2);
    const gone = all.filter(({ shows }) => !shows).length * STEP;
    expect(gone).toBeGreaterThanOrEqual(CROWD.away - STEP);
    for (const [i, { light }] of all.entries())
      if (i > 1) expect(Math.abs(light - all[i - 1]!.light)).toBeLessThan(0.25);
    expect(Math.min(...all.map(({ light }) => light))).toBe(0);
    expect(all.at(-1)!.light).toBe(1);
  });

  it('is there or not at once without a clock', () => {
    ids[0] = 4;
    for (const [lost, shows] of [
      [0.4, true],
      [0.6, false],
      [0.4, true],
    ] as const) {
      // prettier-ignore
      gather(0);
      recall(0, 0);
      expect(fits(0, lost, false, 0)).toBe(shows);
      expect(lightOf(0, shows, 0)).toBe(+shows);
      forget();
    }
  });
});

describe('how long somebody has stood', () => {
  const walk = (id: number, pace: number, stride: number) => {
    let most = 0;
    for (let i = 0; i < 6 / STEP; i++) {
      const along = pace * i * STEP;
      const agent = { kind: 'person', drawSeed: id, lng: 123, lat: 13 + along / 111_000 };
      const flap = Math.floor(along / stride) % 4;
      const rest = restOf({ ...agent, flap } as VisibleAgent, 50 + i * STEP);
      // From their first step on.
      if (along > stride || !pace) most = Math.max(most, rest);
    }
    return most;
  };

  it('is not long for a slow walker, whose steps are far apart', () => {
    for (const pace of [0.25, 0.4, 0.6, 1, 1.4]) expect(walk(100 + pace * 100, pace, 0.35)).toBeLessThan(0.6); // prettier-ignore
    expect(walk(300, 0, 0.35)).toBeGreaterThan(5);
  });
});
