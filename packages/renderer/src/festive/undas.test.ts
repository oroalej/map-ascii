import { expect, it } from 'vitest';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { EXTENT } from '../raster/tile-space';
import { drawn, frameOf, place, seasonOf, viewOf } from './stage.test-utils';
import type { FestiveFrame } from './types';
import { LifeBuilder, LifeLine } from '../life/geometry';
import { On } from '../scenes/stage';
import { undas } from './undas';
import { lngLatIn } from './undas/answers';
import { alleyOf } from './undas/alley';
import { yardsOf, type Yard } from './undas/ground';
import { hourOf } from './undas/hours';
import { comes, doingOf, SITE } from './undas/families';
import { isShown, standsOf } from './undas/people';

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
  candles: { label: 'Candles', share: 0.75, bells: [20 * 60] },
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
  const shown = [20, 23.9, 5].map((hour) => show(at(hour)));
  const flames = shown.map(({ count }) => count("*'"));
  expect(flames[0]).toBeGreaterThan(90);
  // Those who are there stand before some of them, but not in their light.
  expect(lightOf(shown[1]!)).toBeLessThan(0.9 * lightOf(shown[0]!));
  expect(flames[2]).toBeLessThan(0.6 * flames[0]!);
  expect(flames[2]).toBeGreaterThan(8);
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
  expect(flames(30)).toBeGreaterThan(before + 15);
  // For as long as the visitor is here, though Life goes off and on again.
  part.clear!();
  expect(flames(40)).toBeGreaterThan(before + 15);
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
  // The chapel tolls at its hour, not all day.
  expect(of(evening)).toContain('undas-bell');
  expect([12, 19, 21].flatMap((hour) => of(at(hour)))).not.toContain('undas-bell');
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

it('goes on over midnight as it was, and burns nothing before the eve', () => {
  const turn = (month: number, day: number) => [
    hourOf(at(23.98, day === 1 ? { month: month - 1, day: 31 } : { month, day: day - 1 })),
    hourOf(at(0.02, { month, day })),
  ];
  for (const [late, early] of [turn(11, 1), turn(11, 2)]) {
    expect(late!.lit).toBeGreaterThan(0.02);
    expect(early!.lit / late!.lit).toBeCloseTo(1, 1);
    expect(early!.folk / late!.folk).toBeCloseTo(1, 1);
    expect(early!.dressed).toBeCloseTo(late!.dressed);
  }
  // The night before the last day is the best one's, not the last's.
  expect(hourOf(at(2, { day: 2 })).lit).toBeGreaterThan(1.5 * hourOf(at(2)).lit);
  expect(hourOf(at(3, { month: 10, day: 31 })).lit).toBeLessThan(0.6 * hourOf(at(3)).lit);
});

it('makes up no graves in a hole, under a roof or on a road, and shows them on the ground only', () => {
  const box = (x0: number, y0: number, x1: number, y1: number) => corners(x0, y0, x1, y1).slice(0, 4); // prettier-ignore
  const builder = new LifeBuilder();
  builder.line([{ x: units(0), y: units(80) }, { x: units(110), y: units(80) }], LifeLine.roadMinor, 6); // prettier-ignore
  builder.roof('chapel', [box(60, 20, 80, 40)], { x: units(70), y: units(30) });
  builder.cemeteryArea('unmapped', [ring, corners(20, 20, 45, 45)]);
  const open = tileOf(Z, builder.finish());
  const [bare] = yardsOf(open);
  // Their meters count from the first plot, up in the corner.
  const [ox, oy] = [Math.min(...bare!.rings[0]!.map(([x]) => x)) - 8, Math.min(...bare!.rings[0]!.map(([, y]) => y)) - 8]; // prettier-ignore
  const within = (x0: number, y0: number, x1: number, y1: number) =>
    bare!.graves.filter(({ x, y }) => x - ox > x0 && x - ox < x1 && y - oy > y0 && y - oy < y1);
  expect(within(0, 0, 110, 100).length).toBeGreaterThan(200);
  expect(within(20, 20, 45, 45)).toEqual([]);
  expect(within(59, 19, 81, 41)).toEqual([]);
  expect(within(0, 76, 110, 84)).toEqual([]);
  const part = undas();
  const frame = { ...evening, tiles: open };
  const { stage } = show(frame, part);
  const rules = new Set([...stage.rules].filter((_, i) => stage.marks[i * 4 + 3]));
  expect([...rules].filter((on) => !(on & (On.land | On.over)))).toEqual([]);
  expect(part.tap!({ at: place(70, 30), ground: 'building' }, frame)).toBeUndefined();
  expect(part.tap!({ at: place(32, 32) }, frame)).toBeUndefined();
  // Mapped graves are drawn like roofs, and their candles are on them.
  expect(new Set(show(evening).stage.rules)).toContain(On.lit);
});

it('leaves a lamp its switch, and answers only for whom it draws', () => {
  const part = undas();
  show(evening, part);
  const at_ = familyOf(yard, () => true);
  expect(part.tap!({ at: at_, lamp: true }, evening)).toBeUndefined();
  // From farther up every other family is left out.
  const up = undas();
  show(evening, up, viewOf(110, 60, 1.5, 2.5));
  const hidden = familyOf(yard, (own) => !isShown(own, 1.5));
  expect(up.tap!({ at: hidden, ground: 'building' }, evening)).not.toBe('undas-prayer');
  expect(up.tap!({ at: familyOf(yard, (own) => isShown(own, 1.5)), ground: 'building' }, evening)).toBe('undas-prayer'); // prettier-ignore
});

it('has nobody sell in the small hours, nor lay flowers where all graves have some', () => {
  const part = undas();
  const stand = standsOf(yard, alleyOf(yard)!)[0]!;
  const click = { at: lngLatIn(yard, [stand.x, stand.y]), ground: 'grass' } as const;
  const late = at(3);
  show(late, part);
  expect(part.seen!(late)).not.toContain('undas-stands');
  expect(part.tap!(click, late)).not.toBe('undas-flowers');
  show(evening, part);
  expect(part.seen!(evening)).toContain('undas-stands');
  const taps = Array.from({ length: 400 }, () => part.tap!(click, evening));
  expect(taps[0]).toBe('undas-flowers');
  expect(taps.at(-1)).not.toBe('undas-flowers');
});

it('leaves dark ground between the tombs up close, and wider paths between blocks of them', () => {
  const zoomed = show(at(12), undas(), viewOf(110, 40, 0.73, 1.23));
  const rows = zoomed.lines.map((line) => line.trimEnd());
  // The map's own are wall to wall: whatever isn't drawn anew is taken away.
  const covered = Array.from({ length: 40 }, (_, col) => zoomed.stage.marks[(20 * 110 + 20 + col) * 4 + 3]); // prettier-ignore
  expect(covered.every(Boolean)).toBe(true);
  const slabs = zoomed.count('#=%');
  expect(slabs).toBeGreaterThan(150);
  expect(slabs).toBeLessThan(0.35 * 110 * 40);
  expect(rows.filter((line) => !line.trim()).length).toBeGreaterThan(5);
  // By twos, with room beside each, though more where somebody stands or sits.
  const runs = rows.join(' ').match(/[#=%]+/g)!;
  expect(runs.filter((run) => run.length <= 3).length).toBeGreaterThan(0.8 * runs.length);
});

it('counts the graves of rows that run across the map too', () => {
  const turned = [];
  for (let row = 0; row < 12; row++)
    for (let place = 0; place < 20; place++)
      turned.push(units(40 + (place * 2 - row * 3.6) * 0.707), units(5 + (place * 2 + row * 3.6) * 0.707), 97 * row + place); // prettier-ignore
  const area = { id: 'slanted', hasBurials: true, rings: [corners(-20, 0, 120, 120)] };
  const slanted = yardsOf(tileOf(Z, { ...life, graves: turned, cemeteryAreas: [area] }))[0]!;
  expect(slanted.pitch).toEqual([expect.closeTo(2, 0), expect.closeTo(3.6, 0)]);
  const [first] = slanted.graves;
  for (const [i, { row, place }] of slanted.graves.entries())
    expect([row - first!.row, place - first!.place]).toEqual([Math.floor(i / 20), i % 20]);
});
