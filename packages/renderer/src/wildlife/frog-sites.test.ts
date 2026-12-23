import { expect, it } from 'vitest';
import { SITES, sitesIn, suits } from './frog-sites';
import { metersTo, sceneOn, type Land } from './frog-testing';

const field: Land = () => 'farmland';
const places = (sites: ReturnType<typeof sitesIn>) =>
  sites.map(({ key, lng, lat }) => `${key} ${lng.toFixed(7)} ${lat.toFixed(7)}`).sort();

it('keeps every frog where it is however the map moves, and shows more of them from closer by', () => {
  const size: [number, number] = [120, 80];
  const here = sitesIn(sceneOn(field, { size }), 0);
  expect(here.length).toBeGreaterThanOrEqual(3);
  // The same ground from somewhere else.
  const there = sitesIn(sceneOn(field, { size, middle: [30.25, -10.5] }), 0);
  const both = here.filter((site) => {
    const [x, y] = metersTo([site.lng, site.lat]);
    return x > -29 && y < 28;
  });
  expect(both.length).toBeGreaterThan(0);
  expect(places(there)).toEqual(expect.arrayContaining(places(both)));
  // And with half the ground to a character.
  const closer = sitesIn(sceneOn(field, { size: [60, 40], wide: 0.35 }), 0);
  const inside = here.filter((site) => {
    const [x, y] = metersTo([site.lng, site.lat]);
    return Math.abs(x) < 29 && Math.abs(y) < 19;
  });
  expect(places(closer)).toEqual(expect.arrayContaining(places(inside)));
  expect(closer.length).toBeGreaterThan(inside.length);
});

it('has a few in a view that is all field, fewer on a phone, and never a crowd', () => {
  const count = (size: [number, number], wide: number) => {
    let all = 0;
    for (let i = 0; i < 6; i++) {
      const found = sitesIn(sceneOn(field, { size, wide, middle: [i * 300, i * 170] }), 1).length;
      expect(found).toBeLessThanOrEqual(SITES.most);
      all += found;
    }
    return all / 6;
  };
  // A desktop at zoom 19, a phone there, and a desktop at zoom 21.
  const [desktop, phone, close] = [count([280, 158], 1.02), count([60, 134], 1.02), count([70, 40], 0.29)]; // prettier-ignore
  expect(desktop).toBeGreaterThan(5);
  expect(desktop).toBeLessThan(10);
  expect(phone).toBeGreaterThan(2);
  expect(phone).toBeLessThan(desktop);
  expect(close).toBeGreaterThan(3);
  expect(close).toBeLessThan(10);
});

it('has them on fields, at the edge of fresh water, and by the kerb in the puddles alone', () => {
  // Bare ground with a pond in it, a street, and houses; then the sea in place of the pond.
  const land =
    (water: 'water_area' | 'water_sea'): Land =>
    (x, y) =>
      Math.hypot(x + 25, y) < 15 ? water : Math.abs(x - 20) < 4 ? 'road_minor' : x > 30 ? 'building' : 'terrain'; // prettier-ignore
  const look = (water: 'water_area' | 'water_sea', wet: number) => {
    const scene = sceneOn(land(water), { size: [100, 60], wide: 0.4 });
    return sitesIn(scene, wet).map((site) => ({ ...site, at: metersTo([site.lng, site.lat]) }));
  };
  const soaked = look('water_area', 1);
  const banks = soaked.filter(({ home }) => home === 'bank'),
    puddles = soaked.filter(({ home }) => home === 'puddle');
  expect(banks.length).toBeGreaterThan(0);
  expect(puddles.length).toBeGreaterThan(0);
  expect(banks.length + puddles.length).toBe(soaked.length);
  for (const { at } of banks)
    expect(Math.abs(Math.hypot(at[0] + 25, at[1]) - 15)).toBeLessThan(SITES.bank + 0.8);
  // Where nobody drives over them.
  for (const { at } of puddles) expect(4 - Math.abs(at[0] - 20)).toBeLessThan(SITES.kerb + 0.5);
  expect(look('water_area', 0).every(({ home }) => home === 'bank')).toBe(true);
  expect(look('water_sea', 0)).toEqual([]);
});

it('keeps one in its puddle as the cells round it change with the zoom', () => {
  const street: Land = (x) => (Math.abs(x) < 4 ? 'road_minor' : 'paving');
  const look = (wide: number, land = street) => sceneOn(land, { size: [60, 60], wide });
  const lives = sitesIn(look(0.4), 1).filter(({ home }) => home === 'puddle');
  expect(lives.length).toBeGreaterThan(0);
  // The kerb is a cell further off now, and there is a little less water.
  const now = look(0.3, (x) => (Math.abs(x) < 5.5 ? 'road_minor' : 'paving'));
  const known = new Map(lives.map((site) => [site.key, { site }]));
  expect(places(sitesIn(now, 0.95, known))).toEqual(expect.arrayContaining(places(lives)));
  for (const site of lives) {
    expect(suits(site, now.read!, 0.95)).toBe(true);
    expect(suits(site, now.read!, 0)).toBe(false);
  }
});

it('lets one stay for as long as its ground is what it was', () => {
  const scene = sceneOn(field);
  const [site] = sitesIn(scene, 0);
  expect(suits(site!, scene.read!, 0)).toBe(true);
  // Another year, there is a house; and off the screen nobody knows.
  expect(suits(site!, sceneOn(() => 'building').read!, 0)).toBe(false);
  expect(suits(site!, sceneOn(field, { middle: [400, 0] }).read!, 0)).toBeUndefined();
});
