// @vitest-environment node
import { OSM_ATTRIBUTION } from '@atlas/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import { apartFromCredits, readCityMeta, withCredits, type MetaState } from './city-meta';

const readFile = vi.fn<(path: string, encoding: 'utf8') => Promise<string>>();
beforeEach(() => {
  readFile.mockReset();
});
const meta = {
  slug: 'fixture',
  name: { en: 'Fixture' },
  subdivisionLabel: { en: 'district' },
  languages: ['en'],
  bounds: [0, 0, 1, 1],
  regionBounds: [0, 0, 1, 1],
  defaultCamera: { lat: 0, lng: 0, zoom: 15 },
  yearRange: [1900, 2026],
  attribution: [],
};
it('reads valid inline metadata', async () => {
  readFile.mockResolvedValue(JSON.stringify(meta));
  await expect(readCityMeta('fixture', readFile)).resolves.toEqual({ status: 'ready', meta });
});
it('only treats ENOENT as missing', async () => {
  readFile.mockRejectedValue({ code: 'ENOENT' });
  await expect(readCityMeta('fixture', readFile)).resolves.toEqual({ status: 'missing' });
  readFile.mockRejectedValue(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
  await expect(readCityMeta('fixture', readFile)).rejects.toThrow('permission denied');
});
it.each(['{', '{}', JSON.stringify({ ...meta, slug: 'other' })])(
  'rejects invalid metadata %s',
  async (source) => {
    readFile.mockResolvedValue(source);
    await expect(readCityMeta('fixture', readFile)).rejects.toThrow();
  },
);
it('sets the credits apart, and nothing where there is no meta', () => {
  const ready = { status: 'ready', meta: { ...meta, attribution: ['A', 'B'] } } as unknown as MetaState; // prettier-ignore
  const { metaState, credits } = apartFromCredits(ready);
  expect(credits).toEqual(['A', 'B']);
  expect(metaState).toEqual({ status: 'ready', meta: { ...meta, attribution: [] } });
  expect(apartFromCredits({ status: 'missing' })).toEqual({ metaState: { status: 'missing' } });
});
it('adds the credit of a file beside the tiles, once', () => {
  const ready = { status: 'ready', meta: { ...meta, attribution: [OSM_ATTRIBUTION] } } as unknown as MetaState; // prettier-ignore
  const credits = (state: MetaState) => state.status === 'ready' && state.meta.attribution;
  const once = withCredits(ready, 'Roofs: X');
  expect(credits(once)).toEqual([OSM_ATTRIBUTION, 'Roofs: X']);
  expect(credits(withCredits(once, 'Roofs: X'))).toEqual(credits(once));
  expect(credits(withCredits(once, undefined, 'Woods: Y', 'Roofs: X'))).toEqual([
    OSM_ATTRIBUTION,
    'Roofs: X',
    'Woods: Y',
  ]);
  expect(withCredits(ready, undefined)).toBe(ready);
  expect(withCredits({ status: 'missing' }, 'Roofs: X')).toEqual({ status: 'missing' });
});
