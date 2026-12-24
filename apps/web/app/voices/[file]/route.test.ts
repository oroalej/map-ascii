// @vitest-environment node
import type { CityPack } from '@atlas/content';
import { expect, it, vi } from 'vitest';
import { loadCity, loadRegistry } from '@/lib/cities';
import { isVoices } from '@/lib/guards';
import { GET, generateStaticParams } from './route';

vi.mock('@/lib/cities', () => ({ loadCity: vi.fn(), loadRegistry: vi.fn() }));
const sources = [{ title: 'Original composition' }];
const hello = { en: 'Hello!' };
const pack = (slug: string, more: Partial<CityPack> = {}) =>
  ({ city: { slug }, ...more }) as CityPack;
const get = async (file: string): Promise<unknown> =>
  (await GET(new Request('http://localhost'), { params: Promise.resolve({ file }) })).json();

it('exports one file for each city, with what its people say and the emoji', async () => {
  const talking = pack('talking', {
    dialogue: {
      native: { code: 'en', label: 'English' },
      translations: [],
      exchanges: [{ id: 'hello', kind: 'talk', lines: [hello], sources }],
    },
    moodWords: { sources, words: [{ moods: ['hot'], subjects: ['person'], lines: [hello] }] },
  });
  const packs = [talking, pack('quiet')];
  vi.mocked(loadRegistry).mockResolvedValue(packs);
  vi.mocked(loadCity).mockImplementation((slug) =>
    Promise.resolve(packs.find(({ city }) => city.slug === slug)),
  );
  expect(await generateStaticParams()).toEqual([{ file: 'talking.json' }, { file: 'quiet.json' }]);
  const voices = await get('talking.json');
  expect(voices).toMatchObject({ lines: { hello: [[hello]] }, words: [{ lines: [hello] }] });
  expect(JSON.stringify(voices)).not.toContain('Original composition');
  const quiet = await get('quiet.json');
  expect(quiet).toMatchObject({ lines: {}, words: [] });
  for (const file of [voices, quiet]) expect(isVoices(file)).toBe(true);
});
