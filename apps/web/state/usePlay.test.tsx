import type { Atlas, AtlasEventMap, PlayKind } from '@atlas/renderer';
import { act, createElement, StrictMode, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { historyFixture } from '@/components/history-fixtures.test-utils';
import { useLifeStore } from './life';
import { playControls, usePlayStore } from './play';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from './store';
import { useTimelineStore } from './timeline';
import { useUiStore } from './ui';
import { usePlay } from './usePlay';

type Tell = (state: AtlasEventMap['playchange']) => void;

/**
 * A map that says at once when a stop ended it, and who there is only when told to, as its code for
 * it loads first.
 */
const fakeAtlas = () => {
  const listeners = new Set<Tell>();
  const tell: Tell = (state) => listeners.forEach((listener) => listener(state));
  const atlas = {
    play: vi.fn((kind: PlayKind | null) => {
      if (kind === null) tell({ kind: null, perched: false });
    }),
    steer: vi.fn(),
    playAction: vi.fn(),
    stopFollowing: vi.fn(),
    on: (event: string, handler: Tell) => {
      if (event === 'playchange') listeners.add(handler);
      return () => listeners.delete(handler);
    },
  };
  return {
    ...atlas,
    atlas: atlas as unknown as Atlas,
    listeners,
    says: (kind: PlayKind | null, perched = false) => act(() => tell({ kind, perched })),
  };
};
type Fake = ReturnType<typeof fakeAtlas>;

let root: Root;
let map: Fake;
const seen = vi.fn<(play: ReturnType<typeof usePlay>) => void>();
const now = () => seen.mock.lastCall![0];
function Probe() {
  const play = usePlay();
  useEffect(() => seen(play));
  return null;
}
const mount = () => act(() => root.render(createElement(Probe)));
const show = (next: Fake | null, status: 'drawing' | 'ready' = 'ready') =>
  act(() => {
    useAtlasInstance.setState({ atlas: next?.atlas ?? null });
    useUiStore.setState({ startup: next && { city: 'example', atlas: next.atlas, status } });
  });
const start = (kind: PlayKind) => act(() => playControls.start(kind));
const stop = () => act(() => playControls.stop());
const asked = () => map.play.mock.calls.map(([kind]) => kind);
const kind = () => usePlayStore.getState().kind;
const press = (code: string) => {
  const event = new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true });
  act(() => void document.body.dispatchEvent(event));
  return event;
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  useAtlasStore.setState(initialAtlasState());
  useLifeStore.setState({ enabled: true });
  usePlayStore.setState({ kind: null, perched: false });
  root = createRoot(document.createElement('div'));
  map = fakeAtlas();
});
afterEach(() => {
  act(() => root.unmount());
  useAtlasInstance.setState({ atlas: null });
  useUiStore.setState({ startup: null });
  useTimelineStore.setState({ history: null });
  vi.unstubAllGlobals();
});

it('waits for the map, then becomes who the store says, and follows its changes', () => {
  usePlayStore.setState({ kind: 'person' });
  mount();
  show(map, 'drawing');
  expect(asked()).toEqual([]);
  show(map);
  expect(asked()).toEqual(['person']);
  map.says('person');
  start('bird');
  map.says('bird');
  map.says('bird', true);
  expect(now()).toMatchObject({ kind: 'bird', perched: true });
  stop();
  expect(asked()).toEqual(['person', 'bird', null]);
  expect(now()).toMatchObject({ kind: null, perched: false });
});

it('stops when the map ends it, or could not begin', () => {
  show(map);
  mount();
  start('person');
  map.says('person');
  map.says(null);
  expect(kind()).toBeNull();
  // Refused at once, and then when its code did not load.
  map.play.mockImplementationOnce(() => map.says(null));
  start('car');
  expect(kind()).toBeNull();
  start('car');
  map.says(null);
  expect(kind()).toBeNull();
  // Nobody was left to stop, and the next one is asked for all the same.
  start('car');
  expect(asked()).toEqual(['person', 'car', 'car', 'car']);
  expect(kind()).toBe('car');
});

it('goes by the newest choice while the map still has the one before', () => {
  show(map);
  mount();
  start('bird');
  map.says('bird');
  start('person');
  map.says('bird', true);
  expect(usePlayStore.getState()).toEqual({ kind: 'person', perched: false });
  start('car');
  map.says('car');
  expect(kind()).toBe('car');
  expect(asked()).toEqual(['bird', 'person', 'car']);
});

it('starts again for the same one after a stop in the same breath, as Back and Forward do', () => {
  show(map);
  mount();
  start('person');
  map.says('person');
  act(() => {
    playControls.stop();
    playControls.restoreFromUrl('person');
  });
  expect(asked()).toEqual(['person', null, 'person']);
  expect(kind()).toBe('person');
});

it('goes on in the map that replaces this one, and leaves the old one be', () => {
  show(map);
  mount();
  start('person');
  map.says('person');
  const next = fakeAtlas();
  show(next, 'drawing');
  expect(next.play).not.toHaveBeenCalled();
  show(next);
  expect(next.play.mock.calls).toEqual([['person']]);
  expect(asked()).toEqual(['person']);
  expect(map.listeners.size).toBe(0);
});

it('stops when Life goes off, and a car also in the past', () => {
  show(map);
  mount();
  start('person');
  act(() => useLifeStore.setState({ enabled: false }));
  expect(kind()).toBeNull();
  act(() => useLifeStore.setState({ enabled: true }));
  start('car');
  act(() => {
    useTimelineStore.setState({ history: historyFixture });
    useAtlasStore.setState({ year: historyFixture.stops[0]!.year });
  });
  expect(kind()).toBeNull();
  start('bird');
  expect(kind()).toBe('bird');
});

it('never begins for a link that names someone who cannot be', () => {
  useLifeStore.setState({ enabled: false });
  usePlayStore.setState({ kind: 'person' });
  show(map);
  mount();
  expect(asked()).toEqual([]);
  expect(kind()).toBeNull();
});

it('has the keys only while someone plays', () => {
  show(map);
  mount();
  expect(press('KeyW').defaultPrevented).toBe(false);
  start('car');
  press('KeyW');
  expect(map.steer).toHaveBeenLastCalledWith({ x: 0, y: 1, by: 'wheel', fast: false });
  now().steer(null);
  expect(map.steer).toHaveBeenLastCalledWith({ x: 0, y: 0, by: 'aim', fast: false });
  now().act();
  expect(map.playAction).toHaveBeenCalledOnce();
  press('Escape');
  expect(kind()).toBeNull();
  expect(press('KeyW').defaultPrevented).toBe(false);
});

it('stops the map when it goes away, and listens no more', () => {
  show(map);
  act(() => root.render(createElement(StrictMode, null, createElement(Probe))));
  start('person');
  act(() => root.unmount());
  expect(asked()).toEqual(['person', null]);
  expect(map.listeners.size).toBe(0);
  root = createRoot(document.createElement('div'));
});
