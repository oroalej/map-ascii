import { expect, it } from 'vitest';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { EXTENT } from '../raster/tile-space';
import { drawn, frameOf, place, seasonOf, viewOf } from './stage.test-utils';
import type { FestiveFrame } from './types';
import { undas } from './undas';
import { lngLatIn } from './undas/answers';
import { alleyOf } from './undas/alley';
import { yardsOf, type Yard } from './undas/ground';
import { hourOf } from './undas/hours';
import { comes, doingOf, SITE, standsOf } from './undas/people';

/** A tile just southeast of the middle of the world, with rows of graves and a street beside them. */
const Z = 16;
const UNIT = 40_075_016.68 / 2 ** Z / EXTENT;
const units = (meters: number) => Math.round(meters / UNIT);
const corners = (x0: number, y0: number, x1: number, y1: number) =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => ({ x: units(x!), y: units(y!) })); // prettier-ignore
const graves: number[] = [];
for (let row = 0; row < 26; row++)
  for (let col = 0; col < 50; col++) {
    // A way in runs down between two halves of them.
    const x = 12 + col * 1.5 + (col >= 25 ? 7 : 0);
    graves.push(units(x), units(12 + row * 2.9), 7001 * row + 31 * col + 5);
  }
const ring = corners(8, 8, 100, 92);
const life = {
  ...{ graves, starts: [0, 2], coords: [units(8), units(94), units(100), units(94)], kinds: [0] },
  cemeteryAreas: [{ id: 'cemetery', hasBurials: true, rings: [ring] }],
};
const tileOf = (z: number, over: object = life) =>
  [{ key: `${z}`, tile: { z, x: 2 ** z / 2, y: 2 ** z / 2 }, life: over }] as unknown as LifeTile[];
const tiles = tileOf(Z);

const season = seasonOf('all-saints', {
  window: { from: { month: 10, day: 31 }, to: { month: 11, day: 2 } },
  candles: { label: 'Candles', share: 0.75 },
  visitors: { share: 0.35, hours: [[0, 0.05], [5, 0.1], [12, 0.45], [18, 1], [20, 1], [23, 0.15]] }, // prettier-ignore
});
const at = (hour: number, over: Partial<FestiveFrame> = {}) =>
  frameOf({ ...{ season, tiles, month: 11, day: 1, minutes: hour * 60, time: 10 }, night: hour > 18 || hour < 5.5 ? 1 : 0, ...over }); // prettier-ignore
const view = viewOf(110, 60, 1, 1.7);
const show = (frame: FestiveFrame, part = undas(), of = view) => drawn(part, frame, of);
const lightOf = ({ stage }: ReturnType<typeof drawn>) =>
  stage.light.reduce((sum, v, i) => (i % 4 === 0 ? sum + v : sum), 0);

const evening = at(20);
const hour = hourOf(evening);
const yard = yardsOf(tiles)[0]!;
const familyOf = ({ sites, graves }: Yard, is: (own: number) => boolean) => {
  const grave = graves[sites.find((n) => comes(graves[n]!, hour) && is(graves[n]!.own))!]!;
  return lngLatIn(yard, [grave.x - grave.dy * SITE, grave.y + grave.dx * SITE]);
};

it('is there only for a season with candles, near enough, where a cemetery is', () => {
  const part = undas();
  expect(part.on(evening)).toBe(true);
  expect(part.on({ ...evening, season: seasonOf('christmas') })).toBe(false);
  expect(part.on({ ...evening, zoom: 14 })).toBe(false);
  expect(part.on({ ...evening, tiles: tileOf(Z, { ...life, graves: [], cemeteryAreas: [] }) })).toBe(false); // prettier-ignore
});

it('burns brightest in the evening, less by night, and a few candles last till dawn', () => {
  const flames = [20, 23.9, 5].map((hour) => show(at(hour)).count("*'"));
  expect(flames[0]).toBeGreaterThan(300);
  expect(flames[1]).toBeLessThan(flames[0]!);
  expect(flames[2]).toBeLessThan(0.6 * flames[0]!);
  expect(flames[2]).toBeGreaterThan(20);
  // It lights the ground by night, and not by day.
  expect(lightOf(show(evening))).toBeGreaterThan(20_000);
  expect(lightOf(show(at(15)))).toBeLessThan(0.1 * lightOf(show(evening)));
});

it('shows the best hour of the night to whoever picks the season on another day', () => {
  const picked = { month: 6, day: 12, preview: true };
  expect(hourOf(at(3, picked)).lit).toBeCloseTo(hourOf(evening).lit);
  // By day it stays the hour it is.
  expect(hourOf(at(15, picked)).minutes).toBe(15 * 60);
});

it('flickers here and there, never all at once', () => {
  const part = undas();
  const [one, next] = [10, 10.4].map((time) => show({ ...evening, time }, part));
  const [a, b] = [one!, next!].map((shown) => shown.count('*'));
  expect(one!.lines).not.toEqual(next!.lines);
  expect(Math.abs(a! - b!) / a!).toBeLessThan(0.15);
  expect(Math.abs(lightOf(one!) - lightOf(next!)) / lightOf(one!)).toBeLessThan(0.1);
});

it('glows from far, also in tiles too coarse for graves', () => {
  const yards = { graveyards: [{ id: 'cemetery', rings: [ring.map(({ x, y }) => ({ x: x / 2, y: y / 2 }))] }] }; // prettier-ignore
  const coarse = tileOf(15, { ...yards, starts: [0], coords: [], kinds: [] });
  const far = show({ ...evening, tiles: coarse, zoom: 15 }, undas(), viewOf(30, 20, 14, 21));
  expect(far.count("*+:'")).toBeGreaterThan(15);
  expect(lightOf(far)).toBeGreaterThan(500);
});

it('passes a flame from grave to grave, which stays lit', () => {
  const part = undas();
  // In the small hours, when hardly anybody is there.
  const late = at(4);
  const flames = (time: number) => show({ ...late, time }, part).count('*');
  const before = flames(10);
  const middle = lngLatIn(yard, [30, 40]);
  expect(part.tap!({ at: middle, ground: 'building' }, late)).toBe('undas-candle');
  const [soon, later] = [flames(10.6), flames(12)];
  expect(later).toBeGreaterThan(soon);
  expect(flames(30)).toBeGreaterThan(before + 60);
  // For as long as the visitor is here, though Life goes off and on again.
  part.clear!();
  expect(flames(40)).toBeGreaterThan(before + 60);
});

it('has a family pray in a ring of lights, and lets a crown answer for itself', () => {
  const part = undas();
  const before = lightOf(show(evening, part));
  const click = { at: familyOf(yard, () => true), ground: 'building' } as const;
  expect(part.tap!({ ...click, ground: 'crown' }, evening)).toBeUndefined();
  expect(part.tap!({ ...click, at: place(700, 700) }, evening)).toBeUndefined();
  expect(part.tap!(click, evening)).toBe('undas-prayer');
  expect(lightOf(show({ ...evening, time: 13 }, part))).toBeGreaterThan(before);
  expect(part.sounds!(evening).filter(({ of }) => of === 'undas-family')).toHaveLength(2);
  show({ ...evening, time: 40 }, part);
  expect(part.sounds!(evening).filter(({ of }) => of === 'undas-family')).toHaveLength(1);
});

it('answers the map’s own candle and its visitors, and nobody else', () => {
  const part = undas();
  show(evening, part);
  const middle = lngLatIn(yard, [30, 40]);
  const who = (over: object) => part.tap!({ at: middle, agent: over as VisibleAgent }, evening);
  expect(part.tap!({ at: middle, placed: 'candle' }, evening)).toBe('undas-flame');
  expect(who({ season: 'visitors' })).toBe('undas-prayer');
  expect(who({ kind: 'dog' })).toBeUndefined();
});

it('sends somebody from a stand with flowers, who lay on a grave from then on', () => {
  const part = undas();
  const count = (time: number) => show({ ...evening, time }, part).count('@%');
  const before = count(10);
  const stand = standsOf(yard, alleyOf(yard)!)[0]!;
  const click = { at: lngLatIn(yard, [stand.x, stand.y]), ground: 'grass' } as const;
  expect(part.tap!(click, evening)).toBe('undas-flowers');
  expect(count(10.3)).toBeGreaterThan(before);
  // The night is the same, so all that is new is what was laid.
  count(20);
  const [laid, never] = [show({ ...evening, time: 60 }, part), show({ ...evening, time: 60 })];
  expect(laid.count('@%')).toBeGreaterThan(never.count('@%'));
});

it('has nobody walk through a handful of graves', () => {
  const few = { ...life, graves: graves.slice(0, 18), cemeteryAreas: [{ ...life.cemeteryAreas[0], rings: [corners(10, 10, 24, 20)] }] }; // prettier-ignore
  const small = at(16, { tiles: tileOf(Z, few) });
  expect(alleyOf(yardsOf(small.tiles)[0]!)).toBeUndefined();
  const part = undas();
  expect(show(small, part).count('o@%')).toBeGreaterThan(0);
  expect(part.sounds!(small).map(({ of }) => of)).not.toContain('undas-blessing');
});

it('is heard by a few sounds, soft music only by night, and nothing far above', () => {
  const part = undas();
  const of = (frame: FestiveFrame) => part.sounds!(frame).map((sound) => sound.of);
  expect(of(evening)).toContain('undas-candles');
  expect(of(evening).length).toBeLessThan(8);
  expect(of(evening)).toContain('undas-guitar');
  expect(of(at(12))).not.toContain('undas-guitar');
  expect(of(at(16))).toContain('undas-blessing');
  expect(of({ ...evening, zoom: 13 })).toEqual([]);
});

it('says and feels something with each click, and now and then by itself', () => {
  const part = undas();
  const told = (time: number) => part.bubbles!({ ...evening, time });
  show(evening, part);
  // Between two of their own.
  expect(told(15)).toEqual([]);
  const middle = lngLatIn(yard, [30, 40]);
  part.tap!({ at: middle, placed: 'candle' }, { ...evening, time: 14 });
  expect(told(15)).toMatchObject([{ topic: 'undas', at: [middle[0], middle[1]] }]);
  part.tap!({ at: familyOf(yard, () => true), ground: 'building' }, { ...evening, time: 24 });
  expect(told(25)).toMatchObject([{ mood: 'pray' }]);
  const [first, same, other] = [told(27.1), told(29), told(36.1)].map((all) => all.at(-1)!);
  expect(first!.id).toBe(same!.id);
  expect(other!.id).not.toBe(first!.id);
  part.clear!();
  expect(told(42)).toEqual([]);
});

it('tells the legend what is on the screen, and leaves a row the season has to the season', () => {
  const part = undas();
  show(evening, part);
  expect(part.seen!(evening)).toEqual(expect.arrayContaining(['undas-candles', 'undas-families']));
  const candle = { kind: 'season-candle', at: [0, 0], seed: 1 } as const;
  expect(part.seen!({ ...evening, fixtures: [candle as never] })).not.toContain('undas-candles');
});

it('cleans and paints on the eve, and has no blessing yet', () => {
  const eve = at(10, { month: 10, day: 31 });
  expect(hourOf(eve).eve).toBe(true);
  expect(hourOf(at(10)).eve).toBe(false);
  const part = undas();
  show(eve, part);
  expect(part.seen!(eve)).not.toContain('undas-blessing');
  const doing = new Set(yard.sites.map((n) => doingOf(yard.graves[n]!.own, hourOf(eve))));
  expect(doing).toContain('paints');
  expect(part.sounds!(eve).map(({ of }) => of)).toContain('undas-broom');
  expect(part.sounds!(at(10)).map(({ of }) => of)).not.toContain('undas-broom');
});
