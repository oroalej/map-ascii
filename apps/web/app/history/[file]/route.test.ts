// @vitest-environment node
import { runtimeHistory, type CityPack } from '@atlas/content';
import { expect, it, vi } from 'vitest';
import { historyFixture } from '@/components/history-fixtures.test-utils';
import { loadCity, loadRegistry } from '@/lib/cities';
import { GET, generateStaticParams } from './route';

vi.mock('@/lib/cities', () => ({ loadCity: vi.fn(), loadRegistry: vi.fn() }));
vi.mock('@atlas/content', () => ({ runtimeHistory: vi.fn() }));
const pack = (slug: string) => ({ city: { slug } }) as CityPack;
const get = async (file: string): Promise<unknown> =>
  (await GET(new Request('http://localhost'), { params: Promise.resolve({ file }) })).json();

it('exports one file for each city with a history', async () => {
  vi.mocked(loadRegistry).mockResolvedValue([pack('old'), pack('new')]);
  vi.mocked(loadCity).mockImplementation((slug) => Promise.resolve(pack(slug)));
  vi.mocked(runtimeHistory).mockImplementation(({ city }) =>
    city.slug === 'old' ? historyFixture : undefined,
  );
  expect(await generateStaticParams()).toEqual([{ file: 'old.json' }]);
  expect(await get('old.json')).toEqual(historyFixture);
});

it('still exports a path when no city has one, as a static export needs', async () => {
  vi.mocked(loadRegistry).mockResolvedValue([pack('new')]);
  vi.mocked(loadCity).mockResolvedValue(undefined);
  vi.mocked(runtimeHistory).mockReturnValue(undefined);
  expect(await generateStaticParams()).toEqual([{ file: '_none.json' }]);
  expect(await get('_none.json')).toBeNull();
});
