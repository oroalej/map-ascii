import { describe, expect, it } from 'vitest';
import { glowOf, type Strike } from '../life/lightning';
import { raisedOf } from '../tilt';
import type { Pen } from '../touch/touches';
import { type Aim, BOLT, Bolts, shapeOf, shineOf, targetOf } from './bolt';
import type { SightScene } from './sights';

const SIZE = [900, 600] as const;
/** Over the ground with one thing on it, so tall, round a point of the screen. */
const over = (x: number, y: number, meters: number, leaves = false): Aim => ({
  size: SIZE,
  metersPerPx: 0.25,
  seen: (point) => {
    const on = Math.abs(point[0] - x) < 40 && Math.abs(point[1] - y) < 40;
    if (!on) return { built: false, leaves: false, foot: point, high: 0 };
    return { built: !leaves, leaves, foot: [x - 6, y - 4], high: raisedOf(meters) };
  },
  ground: ([across, down]) => [123 + across / 1e5, 13 - down / 1e5],
});
const strike = (more: Partial<Strike> = {}): Strike => ({
  ...{ id: 7, since: 0, far: 0.5, side: 0, thunder: 5, twice: true },
  ...more,
});
/** Every character it is drawn with so many s after it struck, with how bright each is. */
const drawnAt = (bolts: Bolts, seconds: number) => {
  const cells = new Map<string, { glyph: string; light: number; glows: boolean }>();
  for (const { draw } of bolts.step({ now: 1000 * seconds } as SightScene))
    draw!({
      ...{ wide: 2, tall: 2.75 },
      mark: (glyph: string, col: number, row: number, color: number, glows = false) => {
        const light = [16, 8, 0].reduce((sum, bit) => sum + ((color >> bit) & 255) / 765, 0);
        cells.set(`${col},${row}`, { glyph, light, glows });
      },
    } as unknown as Pen);
  return cells;
};
/** One that is seen to strike, whatever its dice say. */
const struck = (id: number, twice = true) => {
  const bolts = new Bolts();
  bolts.begin(strike({ id, twice, thunder: 0.2 }), 5, over(330, 200, 14), 0);
  return bolts;
};

describe('what it strikes', () => {
  it('is a tall roof or tree with room for the bolt, and nothing low, in the middle or at the edge', () => {
    expect(targetOf(1, over(300, 200, 14))).toBeDefined();
    expect(targetOf(1, over(300, 200, 14, true))).toBeDefined();
    expect(targetOf(1, over(300, 200, 3))).toBeUndefined();
    expect(targetOf(1, over(450, 300, 14))).toBeUndefined();
    expect(targetOf(1, over(20, 20, 14))).toBeUndefined();
  });

  it('is where its thunder comes from, and as soon as from there', () => {
    const { heard, way: out, high } = targetOf(1, over(270, 300, 14))!;
    const way = out!;
    // It is some 45 m to the left of the middle, and nothing is heard from nearer than 60.
    expect(heard.thunder).toBeCloseTo(60 / 343);
    expect(heard.far).toBe(0);
    expect(heard.side).toBeLessThan(-0.3);
    expect(heard.at[0]).toBeCloseTo(123.00264);
    expect(high).toBe(raisedOf(14));
    // The bolt goes on from there to the left, beyond the edge.
    expect(way[0]).toBeLessThan(-0.25 * 250);
    expect(Math.abs(way[1])).toBeLessThan(0.4 * -way[0]);
  });

  it('is in view for more than half of the strikes, and for all that are right here', () => {
    const share = (thunder: number) =>
      Array.from({ length: 400 }, (_, id) => {
        const bolts = new Bolts();
        bolts.begin(strike({ id, thunder }), 5, over(330, 200, 14), 0);
        return bolts.hit;
      }).filter(Boolean).length / 400;
    expect(share(0.2)).toBe(1);
    expect(share(4)).toBeCloseTo(BOLT.seen, 1);
  });
});

it('runs jagged from what it hit to beyond the edge, with branches that come down beside it', () => {
  for (let id = 0; id < 20; id++) {
    const [bolt, ...branches] = shapeOf(id, [-200, -100], 100);
    expect(bolt![0]!.map(Math.abs)).toEqual([0, 0]);
    expect(bolt!.at(-1)![0]).toBeLessThan(-180);
    const headings = bolt!
      .slice(1)
      .map(([x, y], i) => Math.atan2(y - bolt![i]![1], x - bolt![i]![0]));
    const turns = headings.slice(1).filter((way, i) => Math.abs(way - headings[i]!) > 0.1);
    expect(turns.length).toBeGreaterThan(headings.length / 2);
    expect(branches.length).toBeGreaterThanOrEqual(BOLT.branches[0]);
    // Each goes in toward what it hit, not on out with the bolt.
    const out = ([x, y]: readonly [number, number]) => (-200 * x - 100 * y) / 200 ** 2;
    for (const branch of branches) expect(out(branch.at(-1)!)).toBeLessThan(out(branch[0]!) + 0.01);
  }
});

it('is white at once, stands clear of all around it, and dies away; what it hit glows on', () => {
  const bolts = struck(3);
  const first = drawnAt(bolts, 0.06);
  const lit = [...first.values()].filter(({ glyph }) => glyph !== ' ');
  expect(lit.filter(({ light }) => light === 1).length).toBeGreaterThan(60);
  expect(lit.every(({ glows }) => glows)).toBe(true);
  expect(first.size - lit.length).toBeGreaterThan(100);
  const count = (seconds: number) => drawnAt(bolts, seconds).size;
  expect(count(1.4)).toBeLessThan(10);
  expect(count(1.4)).toBeGreaterThan(0);
  expect(count(BOLT.glows)).toBe(0);
  bolts.clear();
  expect(count(0.06)).toBe(0);
});

/** One that a visitor called down, on a map that doesn't lean. */
const called = (id: number) => {
  const bolts = new Bolts();
  bolts.land({ id, heard: { ...{ far: 0, side: 0, thunder: 0.2 }, at: [123, 13] }, high: 0 }, undefined, 0); // prettier-ignore
  return bolts;
};

it('runs out on all sides over what it hit where a visitor calls it down, seen from above', () => {
  for (let id = 0; id < 12; id++) {
    const cells = [...drawnAt(called(id), 0.06)]
      .filter(([, { glyph }]) => glyph !== ' ')
      .map(([at]) => at.split(',').map(Number) as [number, number]);
    for (const [x, y] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      // prettier-ignore
      expect(Math.max(...cells.map(([col, row]) => col * x + row * y))).toBeGreaterThan(3);
    expect(Math.max(...cells.map(([col]) => Math.abs(col)))).toBeLessThan(20);
  }
  expect([...drawnAt(called(1), BOLT.glows)]).toEqual([]);
});

it.each([60, 30])(
  'brightens no place more than twice in any second, at %i frames a second',
  (fps) => {
    for (let id = 0; id < 24; id++) {
      const own = id % 3 === 0;
      const twice = !own && id % 2 === 0;
      const bolts = own ? called(id) : struck(id, twice);
      const frames = Array.from({ length: 1.6 * fps }, (_, i) => (i + (id % 7) / 7) / fps);
      const all = frames.map((at) => drawnAt(bolts, at));
      // What the map itself has at a place where nothing is drawn (life/lightning.ts).
      const under = frames.map(
        (since) => 0.3 + 0.5 * glowOf(strike({ since, twice, far: 0 }), 0, 19),
      );
      for (const cell of new Set(all.flatMap((cells) => [...cells.keys()]))) {
        let [low, rises, up] = [0.3, 0, false];
        let high = low;
        all.forEach((cells, i) => {
          const light = cells.get(cell)?.glyph === ' ' ? 0 : (cells.get(cell)?.light ?? under[i]!);
          if (up) high = Math.max(high, light);
          else low = Math.min(low, light);
          // A flash is a change of a tenth of the most there can be.
          if (!up && light > low + 0.1) [up, high, rises] = [true, light, rises + 1];
          else if (up && light < high - 0.1) [up, low] = [false, light];
        });
        expect(rises, `${id} ${cell}`).toBeLessThanOrEqual(2);
      }
    }
  },
);

it('shines with the flash, and once more as that flickers', () => {
  const at = (since: number, twice = true) => shineOf({ since, twice });
  expect(at(0.05)).toBe(1);
  expect(at(0.42)).toBeGreaterThan(at(0.36));
  expect(at(0.42, false)).toBeLessThan(at(0.36, false));
});
