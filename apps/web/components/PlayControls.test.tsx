import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SMALL_SCREEN } from '@/lib/screen';
import { useLifeStore } from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { usePlayStore } from '@/state/play';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from '@/state/store';
import { useTimelineStore } from '@/state/timeline';
import { historyFixture } from './history-fixtures.test-utils';
import { PlayControls } from './PlayControls';

let container: HTMLDivElement, root: Root;
let media: { small: boolean; reduced: boolean };
const mediaListeners = new Set<() => void>();

const group = () => container.querySelector('[role=group]')!;
const buttons = () => [...group().querySelectorAll('button')];
const button = (name: string) => buttons().find((one) => one.textContent === name)!;
const choose = (name: string) => act(() => button(name).click());
const chosen = () => group().querySelector('[aria-pressed=true]')?.textContent;
const available = () =>
  buttons()
    .filter((one) => !one.disabled)
    .map((one) => one.textContent);
const reason = () =>
  document.getElementById(group().getAttribute('aria-describedby') ?? '')?.textContent;

beforeEach(() => {
  media = { small: false, reduced: false };
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === SMALL_SCREEN ? media.small : media.reduced;
    },
    addEventListener: (_: string, listener: () => void) => mediaListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => mediaListeners.delete(listener),
  }));
  useAtlasStore.setState(initialAtlasState());
  useAtlasInstance.setState({ atlas: null });
  useLifeStore.setState({ enabled: true });
  useMenuStore.setState({ open: true });
  usePlayStore.setState({ kind: null, perched: false });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  act(() => root.render(<PlayControls />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasStore.setState(initialAtlasState());
  useTimelineStore.setState({ history: null });
  usePlayStore.setState({ kind: null, perched: false });
  useMenuStore.setState({ open: null });
  vi.unstubAllGlobals();
});

it('offers a person, a car and a bird, each told in a few words, and off again', () => {
  expect(container.querySelector('section')!.textContent).toMatch(/^Be a local/);
  expect(available()).toEqual(['Off', 'Person', 'Car', 'Bird']);
  expect(chosen()).toBe('Off');
  expect(reason()).toBeUndefined();
  for (const name of available()) expect(button(name).title).not.toBe('');

  for (const [name, kind] of [
    ['Person', 'person'],
    ['Car', 'car'],
    ['Bird', 'bird'],
    ['Off', null],
  ] as const) {
    choose(name);
    expect(usePlayStore.getState().kind).toBe(kind);
    expect(chosen()).toBe(name);
  }
  expect(useMenuStore.getState().open).toBe(true);
  // As when Esc or a flight ends it.
  act(() => usePlayStore.setState({ kind: 'bird' }));
  act(() => usePlayStore.setState({ kind: null }));
  expect(chosen()).toBe('Off');
});

it('makes way for the map on phones, except for Off', () => {
  act(() => {
    media.small = true;
    for (const changed of mediaListeners) changed();
  });
  choose('Person');
  expect(useMenuStore.getState().open).toBe(false);
  act(() => useMenuStore.setState({ open: true }));
  choose('Off');
  expect(useMenuStore.getState().open).toBe(true);
});

it('says why nobody can be chosen, or no car', () => {
  act(() => useLifeStore.setState({ enabled: false }));
  expect(available()).toEqual([]);
  expect(reason()).toContain('Life on');
  act(() => {
    media.reduced = true;
    for (const changed of mediaListeners) changed();
  });
  expect(available()).toEqual([]);
  expect(reason()).toContain('reduced motion');

  act(() => {
    media.reduced = false;
    for (const changed of mediaListeners) changed();
    useLifeStore.setState({ enabled: true });
    useTimelineStore.setState({ history: historyFixture });
    useAtlasStore.setState({ year: historyFixture.stops[0]!.year });
  });
  expect(available()).toEqual(['Off', 'Person', 'Bird']);
  expect(reason()).toContain('present-day');
});
