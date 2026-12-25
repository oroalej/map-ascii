import { expect, it } from 'vitest';
import type { LifeTile } from '../life/simulate';
import { EXTENT } from '../raster/tile-space';
import { drawn, frameOf, seasonOf, viewOf } from './stage.test-utils';
import type { FestiveFrame } from './types';
import { undas } from './undas';
import { lngLatIn } from './undas/answers';
import { comes, doingOf, sheltered, shelterOf } from './undas/families';
import { yardsOf } from './undas/ground';
import { hourOf } from './undas/hours';

/** Rows of graves just southeast of the middle of the world. */
const UNIT = 40_075_016.68 / 2 ** 16 / EXTENT;
const units = (meters: number) => Math.round(meters / UNIT);
const graves: number[] = [];
for (let row = 0; row < 26; row++)
  for (let col = 0; col < 50; col++)
    graves.push(units(12 + col * 1.5 + (col >= 25 ? 7 : 0)), units(12 + row * 2.9), 7001 * row + 31 * col + 5); // prettier-ignore
const ring = [[8, 8], [100, 8], [100, 92], [8, 92], [8, 8]].map(([x, y]) => ({ x: units(x!), y: units(y!) })); // prettier-ignore
const life = {
  ...{ graves, starts: [0, 2], coords: [units(8), units(94), units(100), units(94)], kinds: [0] },
  cemeteryAreas: [{ id: 'cemetery', hasBurials: true, rings: [ring] }],
};
const tiles = [{ key: '16', tile: { z: 16, x: 2 ** 15, y: 2 ** 15 }, life }] as unknown as LifeTile[]; // prettier-ignore
const season = seasonOf('all-saints', {
  window: { from: { month: 10, day: 31 }, to: { month: 11, day: 2 } },
  candles: { label: 'Candles', share: 0.75 },
  visitors: { share: 0.35, hours: [[0, 0.05], [5, 0.1], [12, 0.45], [18, 1], [20, 1], [23, 0.15]] }, // prettier-ignore
});
const STORM = { rain: 1, wet: 1, storm: true, cover: 1, gale: 1 };
const RAIN = { ...STORM, storm: false, gale: 0 };
const at = (cover: number, over: Partial<FestiveFrame> = {}) =>
  frameOf({ ...{ season, tiles, month: 11, day: 1, minutes: 20 * 60, time: 10, night: 1 }, weather: { ...RAIN, rain: cover, wet: cover, cover }, ...over }); // prettier-ignore
const view = viewOf(110, 60, 1, 1.7);
/** How much of the ground is lit by candles. */
const litOf = ({ stage }: ReturnType<typeof drawn>) =>
  stage.light.reduce((sum, v, i) => sum + Number(i % 4 === 0 && v > 12), 0) / (110 * 60);
const glow = ({ stage }: ReturnType<typeof drawn>) =>
  stage.light.reduce((sum, v, i) => (i % 4 === 0 ? sum + v : sum), 0);
const yard = yardsOf(tiles)[0]!;
const rainy = hourOf(at(1));

it('has fewer families in the rain, all of them under canvas or umbrellas', () => {
  const there = (frame: FestiveFrame) =>
    yard.sites.filter((n) => comes(yard.graves[n]!, hourOf(frame)));
  const [dry, wet] = [there(at(0)), there(at(1))];
  expect(wet.length).toBeLessThan(0.85 * dry.length);
  expect(wet.length).toBeGreaterThan(0.4 * dry.length);
  expect(there(at(1, { weather: STORM })).length).toBeLessThanOrEqual(wet.length);
  const over = (cover: number) =>
    dry.map((n) => shelterOf(yard.graves[n]!.own, hourOf(at(cover)))).filter(Boolean).length;
  // One by one, as each has had enough of it.
  expect([over(0), over(1)]).toEqual([0, dry.length]);
  expect(over(0.5)).toBeGreaterThan(0.2 * dry.length);
  expect(over(0.5)).toBeLessThan(0.8 * dry.length);
  // The painters and sweepers of the eve have stopped.
  const eve = hourOf(at(1, { month: 10, day: 31, minutes: 600, night: 0 }));
  const doing = yard.sites.map((n) => doingOf(yard.graves[n]!.own, eve));
  expect(doing.filter((what) => what === 'paints' || what === 'sweeps')).toEqual([]);
});

it('puts candles out one by one, but for those under something, and lights them again after it', () => {
  const part = undas();
  const show = (cover: number, time: number) => drawn(part, at(cover, { time }), view);
  show(0, 10);
  show(0.25, 11);
  // For a moment smoke is where they were.
  const smoking = drawn(part, at(0.25, { time: 12.2 }), view).count('~');
  expect(smoking).toBeGreaterThan(show(0.25, 30).count('~'));
  show(0.5, 32);
  show(0.75, 33);
  const all = show(1, 60);
  // From farther up it is all one light, which goes down with each of them.
  const far = [0, 0.25, 0.5, 1].map((cover) =>
    glow(drawn(undas(), at(cover), viewOf(24, 14, 5, 8))),
  );
  expect(far).toEqual([...far].sort((a, b) => b - a));
  expect(far.at(-1)!).toBeLessThan(0.7 * far[0]!);
  // Islands of light, not darkness: there is canvas with candles beside it.
  expect(litOf(all)).toBeGreaterThan(0.15);
  expect(litOf(all)).toBeLessThan(0.8);
  expect(all.lines.join('\n')).toMatch(/\*=+\*/);
  expect(sheltered(yard, rainy).size).toBeGreaterThan(yard.sites.length / 2);
  for (const [cover, time] of [[0.75, 61], [0.5, 62], [0.25, 63]] as const) show(cover, time); // prettier-ignore
  const again = show(0, 90);
  // But for how each flame flickers.
  const still = ({ lines }: ReturnType<typeof drawn>) =>
    lines.map((line) => line.replace(/['.]/g, '*'));
  expect(still(again)).toEqual(still(drawn(undas(), at(0, { time: 90 }), view)));
});

it('keeps lit under an umbrella what a click lights in the rain, and what it lit before is as any other', () => {
  const click = { at: lngLatIn(yard, [30, 40]), ground: 'building' } as const;
  const flames = (cover: number, first: number) => {
    const part = undas();
    // In the small hours, when hardly anybody is there.
    const late = (over: number, time: number) => at(over, { time, minutes: 240, day: 2 });
    drawn(part, late(first, 10), view);
    expect(part.tap!(click, late(first, 10))).toBe('undas-candle');
    drawn(part, late(first, 30), view);
    const lit = drawn(part, late(cover, 60), view);
    const never = drawn(undas(), late(cover, 60), view);
    return { more: lit.count("*'") - never.count("*'"), umbrella: lit.lines.join('\n').includes('(@)') }; // prettier-ignore
  };
  const [held, before, dry] = [flames(1, 1), flames(1, 0), flames(0, 0)];
  expect(held.more).toBeGreaterThan(1);
  expect(held.umbrella).toBe(true);
  expect(before.more).toBeLessThan(0.4 * dry.more);
});

it('is softer in the rain, with no broom, and tells the legend of canvas and umbrellas', () => {
  const part = undas();
  const levels = (frame: FestiveFrame) =>
    Object.fromEntries(part.sounds!(frame).map(({ of, level = 1 }) => [of, level]));
  drawn(part, at(1), view);
  const [dry, wet] = [levels(at(0)), levels(at(1))];
  for (const of of ['undas-candles', 'undas-family', 'undas-talk', 'undas-guitar'])
    expect(wet[of]).toBeLessThan(dry[of]!);
  expect(levels(at(1, { month: 10, day: 31, minutes: 600, night: 0 }))).not.toHaveProperty('undas-broom'); // prettier-ignore
  expect(part.seen!(at(1))).toEqual(expect.arrayContaining(['undas-tents', 'umbrellas']));
  expect(part.seen!(at(0))).not.toContain('umbrellas');
});
