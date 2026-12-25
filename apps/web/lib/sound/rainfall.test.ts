// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { loopLevels } from './mix';
import { rainfall } from './rainfall';
import { ground, HALF, scene } from './scene.test-utils';

const LANDS = ['tinRoof', 'tinDrops', 'rainLeaves', 'rainWater', 'rainStreet'] as const;
/** The rain in the air, by its kind. */
const AIR = ['drizzle', 'rain', 'downpour'] as const;
const heard = (over: Partial<Surroundings>) => {
  const levels = loopLevels(scene({ rain: 1, ...over }));
  return (name: (typeof LANDS)[number] | (typeof AIR)[number]) => levels.get(name)?.gain ?? 0;
};
const loudest = (over: Partial<Surroundings>) =>
  LANDS.reduce((best, name) => (heard(over)(name) > heard(over)(best) ? name : best));

it('drums on roofs, patters on leaves and falls on the river and the street, whatever is below', () => {
  expect(loudest(ground({ building: 0.8 }))).toBe('tinRoof');
  expect(loudest(ground({ trees: 0.8 }))).toBe('rainLeaves');
  expect(loudest(ground({ water_area: 0.8 }))).toBe('rainWater');
  expect(loudest(ground({ road_major: 0.8 }))).toBe('rainStreet');
  const field = heard(ground({ farmland: 1 }));
  for (const name of LANDS) expect(field(name)).toBe(0);
  expect(field('downpour')).toBeGreaterThan(0);
});

it('hears most what is right below, and the rest from its side', () => {
  const town = ground({ building: 0.5, trees: 0.3 });
  const over = (below: Surroundings['below']) => heard({ ...town, below });
  const roof = over({ building: { share: 1, side: 0 } });
  const tree = over({ tree: { share: 1, side: 0 } });
  expect(roof('tinRoof')).toBeGreaterThan(1.3 * tree('tinRoof'));
  expect(tree('rainLeaves')).toBeGreaterThan(1.3 * roof('rainLeaves'));
  const bank = loopLevels(
    scene({ rain: 1, nearby: { water_area: { share: 0.3, side: 0.4 } }, below: {} }),
  ).get('rainWater')!;
  expect(bank.pan).toBeGreaterThan(0.4);
  expect(bank.near).toBeLessThan(1);
});

it('only ticks on iron in a drizzle, and drums in a downpour', () => {
  const under = (rain: number) => heard({ ...ground({ building: 0.8 }), rain });
  expect(under(0.2)('tinDrops')).toBeGreaterThan(4 * under(0.2)('tinRoof'));
  expect(under(1)('tinRoof')).toBeGreaterThan(under(0.5)('tinRoof'));
  expect(under(1)('tinDrops')).toBe(0);
  expect(under(0)('tinDrops')).toBe(0);
});

it('gets no louder altogether: the rain in the air makes room for it', () => {
  const sum = (over: Partial<Surroundings>) => Math.hypot(...[...AIR, ...LANDS].map(heard(over)));
  for (const cover of [
    { building: 0.9 },
    { trees: 0.9 },
    { water_area: 1 },
    { building: 0.45, road_minor: 0.25, trees: 0.2 },
  ])
    for (const rain of [0.2, 0.5, 1])
      expect(sum({ ...ground(cover), rain }) / sum({ rain }), `${rain}`).toBeLessThan(1.15);
  expect(rainfall(scene({ rain: 1 })).bare).toBe(1);
  // From far up nobody is under anything.
  expect(rainfall(scene({ rain: 1, zoom: 14, ...ground({ trees: 1 }) })).bare).toBe(1);
});

it('lets a little cloud rain on what lies under it', () => {
  const cloud = (cls: 'building' | 'farmland', lng = 0) =>
    loopLevels(
      scene({
        showers: [{ lng: lng * HALF, lat: 0, rain: 1 }],
        underfoot: () => ({ cls, street: false }),
      }),
    );
  const roof = cloud('building', 0.3).get('tinRoof')!;
  expect(roof.pan).toBeGreaterThan(0);
  expect(roof.gain).toBeLessThan(heard(ground({ building: 1 }))('tinRoof'));
  expect(cloud('farmland').get('tinRoof')).toBeUndefined();
});

it('hears a hard rain come over the roofs from its side, ever louder, before the first drop', () => {
  const comes = (seconds: number, cover: Parameters<typeof ground>[0] = { building: 0.6 }) =>
    loopLevels(
      scene({ ...ground(cover), rain: 0, rainEdge: { hard: 1, comes: seconds, side: 0.8 } }),
    ).get('tinRoof');
  const [far, near, here] = [4, 2, 0.2].map((seconds) => comes(seconds)!);
  expect(near!.gain).toBeGreaterThan(1.5 * far!.gain);
  expect(here!.gain).toBeGreaterThan(1.5 * near!.gain);
  expect(far!.pan).toBeGreaterThan(0.5);
  expect(here!.pan).toBeLessThan(0.3);
  expect(comes(8)?.gain ?? 0).toBe(0);
  expect(comes(1, { farmland: 1 })?.gain ?? 0).toBe(0);
  // Once it is here it is at its loudest.
  expect(heard(ground({ building: 0.6 }))('tinRoof')).toBeGreaterThan(here!.gain);
  expect(rainfall(scene({ rain: 0, rainEdge: { hard: 1, comes: 1, side: 0 } })).bare).toBe(1);
});
