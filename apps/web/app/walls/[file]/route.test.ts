// @vitest-environment node
import type { CityPack } from '@atlas/content';
import { expect, it, vi } from 'vitest';
import { loadCity, loadRegistry } from '@/lib/cities';
import { isFacades } from '@/lib/guards';
import { GET, generateStaticParams } from './route';

vi.mock('@/lib/cities', () => ({ loadCity: vi.fn(), loadRegistry: vi.fn() }));
const get = async (file: string): Promise<unknown> =>
  (await GET(new Request('http://localhost'), { params: Promise.resolve({ file }) })).json();

it('exports one file for each city, with its walls but no sources', async () => {
  const look = { building: 'osm:way/1', color: '#c8553a', sign: 'BANK' };
  const packs = [
    {
      city: {
        slug: 'known',
        facades: [{ ...look, height: 13, name: 'Bank', source: { title: 'Street picture' } }],
      },
    },
    { city: { slug: 'plain' } },
  ] as CityPack[];
  vi.mocked(loadRegistry).mockResolvedValue(packs);
  vi.mocked(loadCity).mockImplementation((slug) =>
    Promise.resolve(packs.find(({ city }) => city.slug === slug)),
  );
  expect(await generateStaticParams()).toEqual([{ file: 'known.json' }, { file: 'plain.json' }]);
  const walls = await get('known.json');
  expect(walls).toEqual([look]);
  expect(await get('plain.json')).toEqual([]);
  expect(isFacades(walls)).toBe(true);
  for (const wrong of [undefined, {}, [{ sign: 'BANK' }]]) expect(isFacades(wrong)).toBe(false);
});
