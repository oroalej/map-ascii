import type { Atlas, AtlasEventMap } from '@atlas/renderer';
import type { Tour } from '@atlas/shared';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { goToEntry } from '@/components/SearchBox';
import { historyFixture } from '@/components/history-fixtures.test-utils';
import { PRESENT_YEAR } from '@/lib/timeline';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from './store';
import { pastShown, timelineControls, useTimelineStore } from './timeline';
import { tourControls, useTourStore } from './tour';
import { useAtlasEvents } from './useAtlasEvents';
import { PLAY_STEP_MS, useTimeline } from './useTimeline';
import { useTourPlayer } from './useTourPlayer';
import { useUiStore } from './ui';
import { useUrlSync } from './useUrlSync';

const camera = { lat: 1, lng: 2, zoom: 17 };
type Handler = (payload: unknown) => void;
let handlers: Map<string, Handler>;
let root: Root,
  reducedMotion: boolean,
  serial = 0;
const atlas = {
  on: (event: string, handler: Handler) => {
    handlers.set(event, handler);
    return () => handlers.delete(event);
  },
  getStats: () => ({ readyMs: 1 }),
  getCamera: () => camera,
  setCamera: vi.fn(),
  flyTo: vi.fn(),
  setSelected: vi.fn(),
  setHighlighted: vi.fn(),
  setHistory: vi.fn(),
  setYear: vi.fn(),
  stopProcession: vi.fn(),
};
const emit = <K extends keyof AtlasEventMap>(event: K, payload: AtlasEventMap[K]) =>
  act(() => void handlers.get(event)?.(payload));
const store = () => useAtlasStore.getState();
const press = (key: string) =>
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true })));
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

function App({ city, hasHistory }: { city: string; hasHistory: boolean }) {
  useTourPlayer(city, true);
  useTimeline(city, hasHistory);
  useUrlSync();
  useAtlasEvents();
  return null;
}
/** Every city is loaded once per page, so each test takes a new one. */
const open = async (search = '', hasHistory = true) => {
  window.history.replaceState(null, '', `/example${search}`);
  await act(async () => {
    root.render(createElement(App, { city: `city-${serial++}`, hasHistory }));
    await vi.advanceTimersByTimeAsync(0);
  });
};
const toggle = () =>
  act(async () => {
    timelineControls.toggle();
    await vi.advanceTimersByTimeAsync(0);
  });
/** The renderer answers a new year at once, and again when it has drawn it. */
const drawn = (year = store().year) => emit('yearchange', { year, ready: true });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  reducedMotion = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(historyFixture) }),
    ),
  );
  handlers = new Map();
  atlas.setYear.mockImplementation((year: number) =>
    handlers.get('yearchange')?.({ year, ready: false }),
  );
  useAtlasStore.setState({ ...initialAtlasState(), camera });
  useAtlasInstance.setState({ atlas: atlas as unknown as Atlas });
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  useAtlasInstance.setState({ atlas: null });
  useUiStore.setState({ procession: null, clickable: new Set() });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('loads the history only once someone opens the timeline', async () => {
  await open();
  expect(store()).toMatchObject({ year: PRESENT_YEAR, timelineOpen: false });
  expect(fetch).not.toHaveBeenCalled();
  await toggle();
  await toggle();
  await toggle();
  expect(store().timelineOpen).toBe(true);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(`/history/city-${serial - 1}.json`);
});

it('shows a shared year without animating, once its history is there', async () => {
  await open('?lat=1&lng=2&z=17&year=1700');
  expect(store()).toMatchObject({ year: 1700, timelineOpen: true });
  expect(atlas.setHistory).toHaveBeenCalledWith(historyFixture);
  expect(atlas.setYear).toHaveBeenCalledExactlyOnceWith(1700, { animate: false });
  expect(pastShown(useTimelineStore.getState().history, store().year)).toBe(true);
  expect(pastShown(useTimelineStore.getState().history, 2016)).toBe(false);
});

it('follows Back and Forward, and leaves the present out of the URL', async () => {
  await open('?lat=1&lng=2&z=17&year=1887');
  window.history.replaceState(null, '', '/example?lat=1&lng=2&z=17&year=1845');
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
  expect(atlas.setYear).toHaveBeenLastCalledWith(1845, { animate: false });
  act(() => timelineControls.toStop(6));
  pass(250);
  expect(store().year).toBe(PRESENT_YEAR);
  expect(window.location.search).not.toContain('year');
  act(() => timelineControls.toStop(2));
  pass(250);
  expect(window.location.search).toContain('year=1887');
});

it('ignores Y and a year in a city without a history', async () => {
  await open('?year=1887', false);
  press('y');
  expect(store().timelineOpen).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
  expect(atlas.setYear).not.toHaveBeenCalled();
});

it('plays from the first stop, waits for each map and stops at the last', async () => {
  await open();
  await toggle();
  expect(atlas.setYear).toHaveBeenLastCalledWith(PRESENT_YEAR, { animate: false });
  drawn();
  press(' ');
  expect(store()).toMatchObject({ playing: true, year: 1573 });
  expect(atlas.setYear).toHaveBeenLastCalledWith(1573, { animate: true });
  pass(PLAY_STEP_MS * 3);
  expect(store().year).toBe(1573);
  // A year already left does not count.
  drawn(PRESENT_YEAR);
  pass(PLAY_STEP_MS * 3);
  expect(store().year).toBe(1573);
  drawn();
  pass(PLAY_STEP_MS - 1);
  expect(store().year).toBe(1573);
  pass(1);
  expect(store().year).toBe(1845);
  const seen = [];
  while (store().playing) {
    seen.push(store().year);
    drawn();
    pass(PLAY_STEP_MS);
  }
  expect(seen).toEqual([1845, 1887, 2016, 2017, 2018]);
  expect(store().year).toBe(PRESENT_YEAR);
  press(' ');
  expect(store()).toMatchObject({ playing: true, year: 1573 });
  press(' ');
  drawn();
  pass(PLAY_STEP_MS * 2);
  expect(store()).toMatchObject({ playing: false, year: 1573 });
});

it('steps without animation under reduced motion', async () => {
  reducedMotion = true;
  await open('?year=1573');
  act(() => timelineControls.togglePlay());
  drawn();
  pass(PLAY_STEP_MS);
  expect(atlas.setYear).toHaveBeenLastCalledWith(1845, { animate: false });
});

it('returns to the present on closing, and stops playing', async () => {
  await open('?lat=1&lng=2&z=17&year=1845');
  act(() => timelineControls.togglePlay());
  press('Y');
  expect(store()).toMatchObject({ year: PRESENT_YEAR, timelineOpen: false, playing: false });
  expect(atlas.setYear).toHaveBeenLastCalledWith(PRESENT_YEAR, { animate: true });
  pass(250);
  expect(window.location.search).not.toContain('year');
});

it('returns to the present for a search result and an opened landmark', async () => {
  await open('?lat=1&lng=2&z=17&year=1845');
  const push = vi.spyOn(window.history, 'pushState');
  act(() =>
    goToEntry(
      { id: 'osm:way/7', name: 'Mall', altNames: [], type: 'place', lat: 3, lng: 4, zoomHint: 17 },
      'keyboard',
    ),
  );
  expect(store().year).toBe(PRESENT_YEAR);
  expect(push.mock.lastCall?.[2]).not.toContain('year');
  act(() => {
    timelineControls.toStop(1);
    useUiStore.setState({ clickable: new Set(['landmark/a']) });
  });
  const feature = { id: 'osm:way/8', class: 'monument', landmarkId: 'landmark/a' } as const;
  const click = { featureId: feature.id, lngLat: [1, 2], point: [3, 4] } as const;
  emit('click', { ...click, feature: { ...feature, landmarkId: 'landmark/b' } } as never);
  expect(store().year).toBe(1845);
  emit('click', { ...click, feature } as never);
  expect(store()).toMatchObject({ year: PRESENT_YEAR, selectedId: feature.id });
});

it('shows the year of a tour step, and the present for a tour that sets none', async () => {
  const tour = (id: string, years: (number | undefined)[]): Tour => ({
    id: `tour/${id}`,
    title: { en: id },
    status: 'draft',
    steps: years.map((year) => ({ camera, duration_ms: 1000, narration: { en: id }, year })),
  });
  await open();
  useTourStore.setState({
    dataStatus: 'ready',
    tours: [tour('old', [undefined, 1887, undefined]), tour('new', [undefined])],
  });
  act(() => void tourControls.start('old'));
  expect(store()).toMatchObject({ year: PRESENT_YEAR, timelineOpen: false });
  await act(async () => {
    tourControls.next();
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(store()).toMatchObject({ year: 1887, timelineOpen: true });
  act(() => tourControls.next());
  expect(store().year).toBe(1887);
  act(() => {
    tourControls.prev();
    tourControls.prev();
  });
  expect(store().year).toBe(PRESENT_YEAR);
  act(() => tourControls.next());
  // The visitor's own year pauses the tour, and Space still belongs to it.
  act(() => timelineControls.toStop(0));
  expect(useTourStore.getState().active?.run).toMatchObject({ paused: true, grabbed: true });
  press(' ');
  expect(store()).toMatchObject({ year: 1887, playing: false });
  act(() => void tourControls.start('new'));
  expect(store().year).toBe(PRESENT_YEAR);
});

it('stops a played event on the way into the past', async () => {
  await open('?year=2016');
  useUiStore.setState({ procession: { id: 'procession/a', live: false } as never });
  act(() => timelineControls.toStop(4));
  expect(atlas.stopProcession).not.toHaveBeenCalled();
  act(() => timelineControls.toStop(2));
  expect(atlas.stopProcession).toHaveBeenCalledOnce();
});

it('offers another try after the history failed to load', async () => {
  vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 500 } as Response);
  await open('?year=1845');
  expect(useTimelineStore.getState()).toMatchObject({ status: 'error', history: null });
  await act(async () => {
    timelineControls.load();
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(useTimelineStore.getState().status).toBe('ready');
  expect(atlas.setYear).toHaveBeenLastCalledWith(1845, { animate: false });
});
