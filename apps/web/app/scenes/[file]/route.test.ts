// @vitest-environment node
import type { CityPack } from '@atlas/content';
import { dialogueChoices } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import { loadCity, loadRegistry } from '@/lib/cities';
import { isScenes } from '@/lib/guards';
import { GET, generateStaticParams } from './route';

vi.mock('@/lib/cities', () => ({ loadCity: vi.fn(), loadRegistry: vi.fn() }));
const pack = (slug: string, more: Partial<CityPack> = {}) =>
  ({ city: { slug }, ...more }) as CityPack;
const get = async (file: string): Promise<unknown> =>
  (await GET(new Request('http://localhost'), { params: Promise.resolve({ file }) })).json();

it('exports one file for each city, with its scenes but no words or sources', async () => {
  const dialogue: CityPack['dialogue'] = {
    native: { code: 'en', label: 'English' },
    translations: [],
    exchanges: [
      { id: 'hello', kind: 'talk', lines: [{ en: 'Hello!' }], sources: [{ title: 'Original' }] },
    ],
  };
  const packs = [pack('talking', { dialogue }), pack('quiet')];
  vi.mocked(loadRegistry).mockResolvedValue(packs);
  vi.mocked(loadCity).mockImplementation((slug) =>
    Promise.resolve(packs.find(({ city }) => city.slug === slug)),
  );
  expect(await generateStaticParams()).toEqual([{ file: 'talking.json' }, { file: 'quiet.json' }]);
  const scenes = await get('talking.json');
  expect(scenes).toEqual(dialogueChoices(dialogue));
  expect(JSON.stringify(scenes)).not.toMatch(/Hello|Original/);
  expect(await get('quiet.json')).toEqual([]);
  expect(isScenes(scenes)).toBe(true);
  for (const wrong of [undefined, {}, [{ id: 'hello' }]]) expect(isScenes(wrong)).toBe(false);
});
