import { gzipSync } from 'node:zlib';
import { decodeLay } from '@atlas/shared';
import { CityLay } from '@atlas/shared/schemas';
import { expect, it } from 'vitest';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.lay.json', {
  eager: true,
  import: 'default',
});
const file = CityLay.parse(Object.values(generated)[0]);

it('ships how the fields lie, small enough to wait for before they are drawn', () => {
  expect(gzipSync(JSON.stringify(file)).length).toBeLessThan(8 * 1024);
  const { lines, farmed } = decodeLay(file);
  expect(lines.length).toBeGreaterThan(80);
  // Most of them bend.
  const bent = lines.filter(({ bends }) => bends.some((bend) => Math.abs(bend) > 1 / 1000));
  expect(bent.length / lines.length).toBeGreaterThan(0.6);
  // Squares of 64 m with a field in them, seen by satellite too: much of the land, not all of it.
  const share = farmed.reduce((sum, on) => sum + on, 0) / farmed.length;
  expect(share).toBeGreaterThan(0.02);
  expect(share).toBeLessThan(0.7);
});
