// @vitest-environment node
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { loadCityPacks } from '@atlas/content';
import { runtimeCityLife, runtimeClimate, facadeHeights, runtimeScreens } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import type * as CityMetaModule from '@/lib/city-meta';
import { CityAtlas } from '@/components/CityAtlas';
import { loadCity } from '@/lib/cities';
import { decodeInlineRuntime } from '@/lib/inline-runtime';
import { assertPublishedTourGroups } from '@/lib/published-tour-groups';
import CityPage from './page';

vi.mock('@/lib/tiles-version', () => ({ tilesVersion: vi.fn(() => Promise.resolve('1234abcd')) }));
vi.mock('@/lib/city-meta', async (load) => ({
  ...(await load<typeof CityMetaModule>()),
  readCityMeta: vi.fn().mockResolvedValue({ status: 'missing' }),
}));
vi.mock('@/components/CityAtlas', () => ({ CityAtlas: () => null }));
vi.mock('@/lib/cities', () => ({ loadCity: vi.fn(), loadRegistry: vi.fn() }));
vi.mock('@/lib/published-tour-groups', () => ({
  assertPublishedTourGroups: vi.fn().mockResolvedValue(undefined),
}));

type PageElement = ReactElement<{
  children: ReactElement<{
    runtimeGzip: string;
    metaState: { status: string };
    tilesVersion?: string;
    tourGroups?: { id: string; label: string }[];
  }>;
}>;

const loadedPacks = await loadCityPacks();

describe('city page client boundary', () => {
  it('passes season admission and calendars without pipeline-only geometry', async () => {
    const { packs } = loadedPacks;
    for (const pack of packs) {
      vi.mocked(loadCity).mockResolvedValue(pack);
      const page = (await CityPage({
        params: Promise.resolve({ city: pack.city.slug }),
      })) as PageElement;
      expect(page.props.children.props.tilesVersion).toBe('1234abcd');
      expect(page.props.children.props.metaState).toEqual({ status: 'missing' });
      expect(assertPublishedTourGroups).toHaveBeenCalledWith(pack.city);
      expect(page.props.children.props.tourGroups).toEqual(
        pack.city.tour_groups?.map((group) => ({ id: group.id, label: group.label.en })),
      );
      const runtime = decodeInlineRuntime(page.props.children.props.runtimeGzip);
      expect(runtime.dishes).toEqual(pack.content.dishes);
      expect(runtime.climate).toEqual(pack.city.climate && runtimeClimate(pack.city.climate));
      const life = runtime.cityLife;
      expect(runtime.screens).toEqual(pack.city.screens && runtimeScreens(pack.city.screens));
      expect(runtime.buildingHeights).toEqual(
        pack.city.facades && facadeHeights(pack.city.facades),
      );
      expect(life).toEqual(pack.city.life ? runtimeCityLife(pack.city.life) : undefined);
      for (const season of life?.seasons ?? []) {
        expect(season).not.toHaveProperty('grounds');
        expect(season).not.toHaveProperty('sources');
        for (const installation of season.installations ?? []) {
          expect(installation).not.toHaveProperty('components');
          expect(installation).not.toHaveProperty('sources');
        }
      }
    }
  });
  it('keeps the scenes, the words and the sources of every catalog out of the page', async () => {
    const { packs, errors } = loadedPacks;
    expect(errors).toEqual([]);
    expect(packs.some((pack) => pack.dialogue)).toBe(true);
    for (const pack of packs) {
      vi.mocked(loadCity).mockResolvedValue(pack);
      const page = (await CityPage({
        params: Promise.resolve({ city: pack.city.slug }),
      })) as PageElement;
      expect(page.props.children.type).toBe(CityAtlas);
      const runtime = decodeInlineRuntime(page.props.children.props.runtimeGzip).dialogue;
      if (!pack.dialogue) {
        expect(runtime).toBeUndefined();
        continue;
      }
      expect(runtime).toBeDefined();
      expect(runtime!.native).toEqual(pack.dialogue.native);
      expect(runtime!.translations).toEqual(pack.dialogue.translations);
      expect(runtime!.periods).toEqual(pack.dialogue.periods);
      expect(JSON.stringify(runtime)).not.toMatch(/"(sources|exchanges|choices|lines|also)"/);
    }
  });
  it('shows a city that has nothing but its config', async () => {
    const root = new URL('../../../../packages/content/src/__fixtures__/second', import.meta.url);
    const { packs, errors } = await loadCityPacks(fileURLToPath(root));
    expect(errors).toEqual([]);
    vi.mocked(loadCity).mockResolvedValue(packs[0]);
    const page = (await CityPage({
      params: Promise.resolve({ city: 'puerto-inventado' }),
    })) as PageElement;
    const { runtimeGzip, ...props } = page.props.children.props;
    expect(props).toMatchObject({
      name: 'Puerto Inventado',
      subdivisionLabel: 'barrio',
      timezone: 'America/Santiago',
      quarters: false,
      roofs: false,
      grounds: undefined,
      hasTours: false,
      hasHistory: false,
    });
    expect(decodeInlineRuntime(runtimeGzip)).toEqual({ dishes: [] });
  });
  it('supports a city without a speech catalog', async () => {
    const { packs } = loadedPacks;
    const pack = packs[0]!;
    vi.mocked(loadCity).mockResolvedValue({ ...pack, dialogue: undefined });
    const page = (await CityPage({
      params: Promise.resolve({ city: pack.city.slug }),
    })) as PageElement;
    expect(decodeInlineRuntime(page.props.children.props.runtimeGzip).dialogue).toBeUndefined();
  });
  it('rejects an export whose published tour groups do not match the city', async () => {
    const pack = loadedPacks.packs[0]!;
    vi.mocked(loadCity).mockResolvedValue(pack);
    vi.mocked(assertPublishedTourGroups).mockRejectedValueOnce(new Error('stale published tours'));
    await expect(CityPage({ params: Promise.resolve({ city: pack.city.slug }) })).rejects.toThrow(
      'stale published tours',
    );
  });
  it('does not require a tour sidecar for a city without tours', async () => {
    const pack = loadedPacks.packs[0]!;
    vi.mocked(loadCity).mockResolvedValue({ ...pack, content: { ...pack.content, tours: [] } });
    vi.mocked(assertPublishedTourGroups).mockClear();
    await CityPage({ params: Promise.resolve({ city: pack.city.slug }) });
    expect(assertPublishedTourGroups).not.toHaveBeenCalled();
  });
});
