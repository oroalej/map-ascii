import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LOW_SCREEN } from '@/lib/screen';
import { PRESENT_YEAR } from '@/lib/timeline';
import { usePlayStore } from '@/state/play';
import { initialAtlasState, useAtlasStore } from '@/state/store';
import { timelineControls, useTimelineStore } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { historyFixture } from './history-fixtures.test-utils';
import { Timeline } from './Timeline';

let container: HTMLDivElement, root: Root, small: boolean, low: boolean, width: number;
const render = () => act(() => root.render(createElement(Timeline)));
const slider = () => container.querySelector<HTMLInputElement>('input[type="range"]')!;
const height = () => document.documentElement.style.getPropertyValue('--timeline-height');
const tickLabels = () =>
  [...container.querySelectorAll('[class*="label"]')].map((label) => label.textContent);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  small = low = false;
  width = 900;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === LOW_SCREEN ? low : small,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private changed: () => void) {}
      observe() {
        this.changed();
      }
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(140);
  timelineControls.configure('example', true);
  useTimelineStore.setState({ history: historyFixture, status: 'ready' });
  useAtlasStore.setState({ ...initialAtlasState(), timelineOpen: true });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  timelineControls.configure(null, false);
  useAtlasStore.setState({ tour: null });
  useUiStore.setState({ factsVisible: false });
  usePlayStore.setState({ kind: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('names each stop on the slider and says what is approximate and where it comes from', () => {
  render();
  expect(slider()).toMatchObject({ min: '0', max: '6', value: '6' });
  expect(container.textContent).not.toContain('Sources');
  act(() => timelineControls.toStop(1));
  expect(slider().getAttribute('aria-label')).toBe('Year');
  expect(slider().getAttribute('aria-valuetext')).toBe('1840s: The river is straightened');
  expect(container.querySelector('h2')!.textContent).toBe('The river is straightened');
  expect(container.textContent).toContain('Approximate');
  expect(container.textContent).toContain('illustration or estimates');
  expect(container.querySelector('details a')!.getAttribute('href')).toBe(
    'https://example.com/archive',
  );
  act(() => timelineControls.toStop(2));
  expect(container.textContent).not.toContain('Approximate');
});

it('moves to the stop the slider is dragged to', () => {
  render();
  act(() => {
    // React listens to the native value setter.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider(), '2');
    slider().dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(useAtlasStore.getState().year).toBe(1887);
});

it('marks the years nothing is known about, and drops labels that would collide', () => {
  render();
  const described = document.getElementById(slider().getAttribute('aria-describedby')!)!;
  expect(described.textContent).toBe(
    'No map yet between 1573 and 1840s. No map yet between 1887 and 2016.',
  );
  expect([...container.querySelectorAll('[class*="gapText"]')]).toHaveLength(2);
  expect(tickLabels()).toHaveLength(historyFixture.stops.length);
  act(() => root.unmount());
  root = createRoot(container);
  width = 150;
  render();
  expect(tickLabels()).toEqual(['2016–18', '1573', '2025', '1887']);
});

it('lifts the panels above it, and leaves phones only the year beside an open sheet', () => {
  render();
  expect(height()).toBe('148px');
  act(() => root.unmount());
  expect(height()).toBe('');
  root = createRoot(container);
  small = true;
  useUiStore.setState({ factsVisible: true });
  useAtlasStore.setState({ year: 1845 });
  render();
  expect(container.textContent).toBe('1840s');
  act(() => useAtlasStore.setState({ year: PRESENT_YEAR }));
  expect(container.textContent).toBe('');
  act(() => useUiStore.setState({ factsVisible: false }));
  expect(slider()).not.toBeNull();
});

it('makes way on low screens while the visitor is someone in the city', () => {
  low = true;
  useAtlasStore.setState({ year: 1845 });
  render();
  expect(height()).toBe('148px');
  act(() => usePlayStore.setState({ kind: 'person' }));
  expect(container.textContent).toBe('1840s');
  expect(height()).toBe('');
  act(() => usePlayStore.setState({ kind: null }));
  expect(slider()).not.toBeNull();
  act(() => root.unmount());
  root = createRoot(container);
  low = false;
  usePlayStore.setState({ kind: 'person' });
  render();
  expect(slider()).not.toBeNull();
});

it('takes keyboard focus when the visitor opens it, not when a link or a tour does', () => {
  render();
  expect(document.activeElement).toBe(document.body);
  act(() => timelineControls.close());
  act(() => root.unmount());
  root = createRoot(container);
  act(() => timelineControls.toggle());
  render();
  expect(document.activeElement).toBe(slider());
  const map = document.createElement('canvas');
  map.tabIndex = 0;
  document.body.append(map);
  act(() => root.render(null));
  expect(document.activeElement).toBe(map);
  map.remove();
});

it('closes back to the present', () => {
  render();
  act(() => timelineControls.toStop(0));
  act(() => container.querySelector<HTMLButtonElement>('[aria-label^="Close"]')!.click());
  expect(useAtlasStore.getState()).toMatchObject({ year: PRESENT_YEAR, timelineOpen: false });
});

it('says it is loading, then offers another try', () => {
  useTimelineStore.setState({ history: null, status: 'loading' });
  render();
  expect(container.textContent).toContain('Loading');
  act(() => useTimelineStore.setState({ status: 'error' }));
  expect(container.textContent).toContain('Retry');
});
