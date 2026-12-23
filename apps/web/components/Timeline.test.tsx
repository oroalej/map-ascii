import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Atlas } from '@atlas/renderer';
import { SHORT_SCREEN } from '@/lib/screen';
import { middleOf, PRESENT_YEAR } from '@/lib/timeline';
import { usePlayStore } from '@/state/play';
import { selectPlace } from '@/state/selection';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from '@/state/store';
import { timelineControls, useTimelineStore } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { historyFixture } from './history-fixtures.test-utils';
import { Timeline } from './Timeline';

let container: HTMLDivElement, root: Root, small: boolean, short: boolean, width: number;
const render = () => act(() => root.render(createElement(Timeline)));
const slider = () => container.querySelector<HTMLInputElement>('input[type="range"]')!;
/** The numbers on the map, and what is left of the bar. */
const rest = () => [...container.children].map((child) => child.textContent);
const height = () => document.documentElement.style.getPropertyValue('--timeline-height');
const tickLabels = () =>
  [...container.querySelectorAll('[class*="label"]')].map((label) => label.textContent);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  small = short = false;
  width = 900;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === SHORT_SCREEN ? short : small,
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
  expect(rest()).toEqual(['[1][2]', '1840s']);
  act(() => useAtlasStore.setState({ year: PRESENT_YEAR }));
  expect(rest()).toEqual(['[1]']);
  act(() => useUiStore.setState({ factsVisible: false }));
  expect(slider()).not.toBeNull();
});

it('makes way on short screens while the visitor is someone in the city', () => {
  short = true;
  useAtlasStore.setState({ year: 1845 });
  render();
  expect(height()).toBe('148px');
  act(() => usePlayStore.setState({ kind: 'person' }));
  expect(rest()).toEqual(['[1][2]', '1840s']);
  expect(height()).toBe('');
  act(() => usePlayStore.setState({ kind: null }));
  expect(slider()).not.toBeNull();
  act(() => root.unmount());
  root = createRoot(container);
  short = false;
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

const [flood, fire] = historyFixture.moments;
const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  )!;
const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
const click = (target: HTMLElement) => act(() => target.click());

it('lists the events of the shown stop and opens the story of each', () => {
  small = true;
  render();
  expect(container.textContent).toContain('[1] A mall opens');
  act(() => timelineControls.toStop(0));
  expect(container.textContent).toContain('No events written for these years yet.');
  act(() => timelineControls.toStop(1));
  expect(button('[1] The river floods').getAttribute('aria-current')).toBe('false');
  click(button('[1] The river floods'));
  expect(dialog()!.querySelector('h2')!.textContent).toBe('The river floods');
  expect(dialog()!.textContent).toContain('Map of 1840s · 1 of 2');
  expect(dialog()!.textContent).toContain('About 1840circa');
  expect(dialog()!.textContent).toContain(flood!.text);
  expect(dialog()!.textContent).toContain('is an illustration of this story');
  expect(dialog()!.querySelector('details')!.textContent).toContain('Tells of the flood.');
  expect(button('Previous').disabled).toBe(true);
  click(button('Next: The church burns'));
  expect(dialog()!.querySelector('h2')!.textContent).toBe('The church burns');
  expect(dialog()!.textContent).not.toContain('is an illustration of this story');
  // While the camera is on its way there is nothing to read yet.
  act(() => useTimelineStore.setState({ flying: true }));
  expect(dialog()).toBeNull();
  act(() => useTimelineStore.setState({ flying: false }));
  click(button('Close'));
  expect(dialog()).toBeNull();
});

it('tells about an old place, and leads to what happened there and back', () => {
  small = true;
  render();
  act(() => timelineControls.toStop(2));
  act(() => selectPlace('history/church'));
  expect(dialog()!.querySelector('h2')!.textContent).toBe('Old Church');
  expect(dialog()!.textContent).toContain('On this map since 1573');
  expect(dialog()!.textContent).toContain('Its spot or outline is an estimate.');
  expect(dialog()!.textContent).toContain('Built of bamboo.');
  click(button('The church burns'));
  expect(useAtlasStore.getState()).toMatchObject({ year: 1845, selectedId: fire!.id });
  click(button('About Old Church'));
  expect(useAtlasStore.getState().selectedId).toBe('history/church');
  act(() => timelineControls.toPresent());
  expect(dialog()).toBeNull();
});

it('numbers the events on the map, side by side where they share a place', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const canvas = document.createElement('canvas');
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
  let at = 100;
  const atlas = { on: () => () => {}, project: () => [at, 50] } as unknown as Atlas;
  useAtlasInstance.setState({ atlas, canvas });
  render();
  act(() => timelineControls.toStop(1));
  const pins = [...container.querySelectorAll<HTMLElement>('[aria-hidden="true"] > button')];
  expect(pins.map((pin) => pin.textContent)).toEqual(['[1]', '[2]']);
  const across = () => pins.map((pin) => /translate\((\d+)px/.exec(pin.style.transform)![1]);
  expect(across()).toEqual(['100', '128']);
  // With whoever plays the map moves at every frame, but says so only now and then.
  act(() => usePlayStore.setState({ kind: 'person' }));
  for (at of [110, 120]) {
    frames.splice(0).forEach((run) => run(0));
    expect(across()[0]).toBe(String(at));
  }
  act(() => usePlayStore.setState({ kind: null }));
  act(() => useAtlasStore.setState({ tour: { id: 'walk', step: 0, paused: false } }));
  expect(container.querySelector('[aria-hidden="true"] > button')).toBeNull();
  act(() => useAtlasInstance.setState({ atlas: null, canvas: null }));
});

it('finds the middle of an outline and of a line', () => {
  const ring: [number, number][] = [
    [0, 0],
    [4, 0],
    [4, 2],
    [0, 2],
    [0, 0],
  ];
  expect(middleOf({ type: 'Polygon', coordinates: [ring] })).toEqual([2, 1]);
  expect(middleOf({ type: 'LineString', coordinates: ring.slice(0, 3) })).toEqual([4, 0]);
});
