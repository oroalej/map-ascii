import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { decodeEmergency, encodeEmergency } from '@atlas/shared';
import { CityEmergency } from '@atlas/shared/schemas';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.emergency.json', {
  eager: true,
  import: 'default',
});

it('ships a validated compact network with reachable destinations and excluded guard houses', () => {
  const data = Object.values(generated)[0];
  expect(data).toBeDefined();
  const network = decodeEmergency(CityEmergency.parse(data));
  expect(network.nodes.length).toBeGreaterThan(100);
  expect(network.edges.length).toBeGreaterThan(100);
  for (const kind of ['hospital', 'police', 'fire', 'building'])
    expect(network.targets.some((target) => target.kind === kind)).toBe(true);
  expect(network.targets.map((target) => target.id)).not.toContain('osm:way/222404483');
  expect(network.targets.map((target) => target.id)).not.toContain('osm:way/222405532');
  expect(gzipSync(JSON.stringify(data) + '\n').length).toBeLessThanOrEqual(32 * 1024);
  // Whichever version it is written in, it is the same network, and as it is written now with room left.
  const again = encodeEmergency(network);
  expect(decodeEmergency(again)).toEqual(network);
  expect(gzipSync(JSON.stringify(again) + '\n').length).toBeLessThanOrEqual(28 * 1024);
});
