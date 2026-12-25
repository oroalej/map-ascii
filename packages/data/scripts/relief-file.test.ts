import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { reliefAt, type City } from '@atlas/shared';
import { CityRelief } from '@atlas/shared/schemas';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.relief.json', {
  eager: true,
  import: 'default',
});
const packs = import.meta.glob('../../content/cities/naga/city.json', {
  eager: true,
  import: 'default',
});
const relief = CityRelief.parse(Object.values(generated)[0]);
const city = Object.values(packs)[0] as City;

it('ships the ground of the map, up to the top of its mountain', () => {
  expect(gzipSync(JSON.stringify(relief)).length).toBeLessThan(8 * 1024);
  // The summit is 1,966 m high, and a cell holds the mean of about 230 m of ground.
  const summit = reliefAt(relief, 123.3729, 13.6579);
  expect(summit).toBeGreaterThan(1850);
  expect(summit).toBeLessThan(1970);
  // Panicuason on its foot, and Plaza Rizal in the lowlands.
  expect(Math.abs(reliefAt(relief, 123.3179, 13.6633) - 326)).toBeLessThan(20);
  expect(reliefAt(relief, 123.185, 13.6232)).toBeLessThan(20);
});

it('reaches up into the clouds of the pack, with the view of the mountain on its slopes', () => {
  const { view, clouds } = city.climate!.mountain!;
  const lowest = Math.min(...clouds.hours.map(([, , base]) => base));
  expect(reliefAt(relief, 123.3729, 13.6579)).toBeGreaterThan(lowest);
  expect(reliefAt(relief, view.lng, view.lat)).toBeGreaterThan(lowest);
});
