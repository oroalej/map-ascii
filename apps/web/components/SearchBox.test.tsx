import type { Atlas } from '@atlas/renderer';
import { searchOptions, type MountainConfig, type SearchEntry } from '@atlas/shared';
import MiniSearch from 'minisearch';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadSearch } from '@/lib/search';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from '@/state/store';
import { attachUrlSync } from '@/state/useUrlSync';
import { LandmarkFacts } from './LandmarkFacts';
import { SearchBox } from './SearchBox';

const mountain: MountainConfig = {
  name: { en: 'Mount Sample' },
  altNames: ['Mt. Sample', 'clouds'],
  view: { lat: 1.5, lng: 2.5, zoom: 15 },
  foot: 100,
  clouds: { hours: [], months: [], cap: [] },
  source: 'Synthetic',
};
const street: SearchEntry = {
  id: 'street/sample',
  name: 'Sample Street',
  altNames: [],
  type: 'street',
  lat: 1,
  lng: 2,
  zoomHint: 17,
};
const flyTo = vi.fn(),
  setHighlighted = vi.fn();
let container: HTMLDivElement, root: Root, detach: () => void;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  const index = new MiniSearch<SearchEntry>(searchOptions);
  index.add(street);
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith('.search-index.json')
          ? Response.json({ version: 1, entries: [street], index })
          : new Response(null, { status: 404 }),
      ),
    ),
  );
  window.history.replaceState(null, '', '/test?lat=9&lng=9&z=17');
  useAtlasStore.setState({ ...initialAtlasState(), camera: { lat: 9, lng: 9, zoom: 17 } });
  useAtlasInstance.setState({ atlas: { flyTo, setHighlighted } as unknown as Atlas });
  detach = attachUrlSync();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  detach();
  container.remove();
  useAtlasInstance.setState({ atlas: null });
  useAtlasStore.setState(initialAtlasState());
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

const field = () => container.querySelector('input')!;
const type = (query: string) =>
  act(() => {
    // React listens to the native value setter.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), query);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
const results = () => [...container.querySelectorAll('[role=option]')].map((o) => o.textContent);

it("finds the pack's mountain, flies there on Enter, and opens nothing it has no facts for", async () => {
  act(() =>
    root.render(
      <>
        <SearchBox city="test" subdivisionLabel="district" mountain={mountain} />
        <LandmarkFacts city="test" subdivisionLabel="district" landmarks={[]} />
      </>,
    ),
  );
  await act(async () => {
    field().focus();
    await loadSearch('test');
  });
  type('clouds');
  expect(results()).toEqual(['Mount Sample']);
  type('sample');
  expect(results()).toEqual(['Mount Sample', 'Sample Street']);

  const visits = window.history.length;
  act(
    () =>
      void field().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      ),
  );
  expect(flyTo).toHaveBeenCalledExactlyOnceWith({ lat: 1.5, lng: 2.5, zoom: 15 });
  expect(container.querySelector('[role=dialog]')).toBeNull();
  // As for a street: a link that names what was picked, and Back returns to where the map was.
  expect(window.location.search).toBe('?lat=9&lng=9&z=17&sel=mountain/clouds');
  expect(window.history.length).toBe(visits + 1);
});
