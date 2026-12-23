import type { Atlas, AtlasEventMap, InView, LegendFocus } from '@atlas/renderer';
import * as rendererExports from '@atlas/renderer/hud';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from '@/state/store';
import { useLifeStore } from '@/state/life';
import { useEmojiStore } from '@/state/emoji';
import { useMenuStore } from '@/state/menu';
import { useUiStore } from '@/state/ui';
import { Hud } from './Hud';

function renderer() {
  const focus = vi.fn<(descriptor: LegendFocus | null) => void>();
  const listeners = new Map<keyof AtlasEventMap, Set<(value: unknown) => void>>();
  const on: Atlas['on'] = (event, handler) => {
    const listener = (value: unknown) => handler(value as AtlasEventMap[typeof event]);
    const subscribers = listeners.get(event) ?? new Set();
    subscribers.add(listener);
    listeners.set(event, subscribers);
    return () => {
      subscribers.delete(listener);
    };
  };
  return {
    atlas: {
      on,
      getSeason: () => null,
      setFocus: focus,
      getStats: () => ({ quality: { choice: 'high', tier: 0, name: 'high' } }),
    } as unknown as Atlas,
    emit<K extends keyof AtlasEventMap>(event: K, value: AtlasEventMap[K]) {
      for (const listener of listeners.get(event) ?? []) listener(value);
    },
    listeners,
    focus,
  };
}

let container: HTMLDivElement, root: Root;
const legend = () => container.querySelector('details')!;
const labels = () => [...legend().querySelectorAll('li')].map((li) => li.textContent);
const select = (id: string | null) => act(() => useAtlasStore.getState().setSelected(id));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve([]) }));
  useAtlasStore.setState({ ...initialAtlasState(), camera: { lng: 0, lat: 0, zoom: 19 } });
  useLifeStore.setState({ enabled: false });
  useEmojiStore.setState({ enabled: true });
  useUiStore.setState({
    startup: null,
    legendFocus: null,
    lifeHover: null,
    processions: [],
    procession: null,
    factsVisible: false,
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
it('defers subdivisions until the matching atlas has drawn and handles a late subscription', async () => {
  const instance = renderer();
  useAtlasInstance.setState({ atlas: instance.atlas });
  useUiStore.setState({ startup: { city: 'test', atlas: instance.atlas, status: 'drawing' } });
  await act(async () => {
    root.render(createElement(Hud, { city: 'test', subdivisionLabel: 'district' }));
    await Promise.resolve();
  });
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => {
    useUiStore.setState({ startup: { city: 'test', atlas: instance.atlas, status: 'ready' } });
    await Promise.resolve();
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => {
    useUiStore.setState({ startup: { city: 'next', atlas: instance.atlas, status: 'ready' } });
    root.render(createElement(Hud, { city: 'next', subdivisionLabel: 'district' }));
    await Promise.resolve();
  });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith('/tiles/next.subdivisions.json');
});
it('passes the illustrative rice disclosure to the legend and restores the absent-calendar label', async () => {
  const instance = renderer();
  useAtlasInstance.setState({ atlas: instance.atlas });
  const climate = {
    wind: [],
    default: { from: 90, strength: 'breeze' as const },
    source: 'Fixture',
    crops: {
      rice: {
        calendar: [
          { from: '01-01', stage: 'fallow' as const },
          { from: '06-01', stage: 'growing' as const },
        ],
        source: 'Fixture',
      },
    },
  };
  await act(async () => {
    root.render(createElement(Hud, { city: 'test', subdivisionLabel: 'district', climate }));
    await Promise.resolve();
  });
  act(() => instance.emit('classeschange', ['farmland']));
  expect(labels().some((label) => label?.includes('Farmland (illustrative rice stages)'))).toBe(
    true,
  );
  await act(async () => {
    root.render(createElement(Hud, { city: 'test', subdivisionLabel: 'district' }));
    await Promise.resolve();
  });
  expect(labels().some((label) => label?.includes('illustrative rice'))).toBe(false);
  expect(labels().some((label) => label?.includes('Farmland'))).toBe(true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasInstance.setState({ atlas: null });
  useAtlasStore.setState(initialAtlasState());
  useLifeStore.setState({ enabled: true });
  useEmojiStore.setState({ enabled: true });
  useMenuStore.setState({ coordinates: false });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('leaves the controls to the menu, and shows coordinates while it asks for them', async () => {
  useAtlasStore.setState({ camera: { lat: 13.62, lng: 123.19, zoom: 17 } });
  await mount(renderer());
  const readouts = container.querySelector('[data-touring]')!;
  const coordinates = () => readouts.querySelector('[aria-label="Coordinates"]')?.textContent;
  expect(readouts.querySelector('button, input, select')).toBeNull();
  expect(coordinates()).toBeUndefined();
  act(() => useMenuStore.setState({ coordinates: true }));
  expect(coordinates()).toBe('13.62000, 123.19000');
  act(() => useAtlasStore.getState().setCamera({ lat: 13.63 }));
  expect(coordinates()).toBe('13.63000, 123.19000');
});

it.each([640, 640.5, 641])('matches the compact CSS breakpoint at %s CSS pixels', async (width) => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 640px)' && width <= 640,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await mount(renderer());
  expect(legend().open).toBe(width > 640);
});

it('focuses Heritage separately and updates Landmark overlap as live membership changes', async () => {
  const instance = renderer();
  await mount(instance);
  const button = (label: string) =>
    [...legend().querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      candidate.textContent?.includes(label),
    )!;
  act(() =>
    instance.emit('classeschange', [
      'marker_landmark',
      'marker_heritage',
      'marker_school',
      'marker_religious',
    ]),
  );
  select('osm:way/heritage');
  act(() => button('Heritage').click());
  expect(useUiStore.getState().legendFocus).toBe('class:marker_heritage');
  expect(instance.focus).toHaveBeenLastCalledWith({ classes: ['marker_heritage'], life: [] });
  act(() => button('Landmark').click());
  expect(useUiStore.getState().legendFocus).toBe('class:marker_landmark');
  expect(instance.focus).toHaveBeenLastCalledWith({
    classes: ['marker_landmark', 'marker_heritage'],
    life: [],
  });
  act(() => instance.emit('classeschange', ['marker_heritage']));
  expect(useUiStore.getState().legendFocus).toBe('class:marker_landmark');
  expect(instance.focus).toHaveBeenLastCalledWith({ classes: ['marker_heritage'], life: [] });
  act(() => instance.emit('classeschange', ['marker_landmark']));
  expect(instance.focus).toHaveBeenLastCalledWith({ classes: ['marker_landmark'], life: [] });
  expect(button('Heritage')).toBeUndefined();
  expect(useAtlasStore.getState().selectedId).toBe('osm:way/heritage');
  act(() => button('Landmark').click());
  expect(instance.focus).toHaveBeenLastCalledWith(null);
});

it('suppresses phone bottom controls for visible facts and retains tour suppression after close', async () => {
  await mount(renderer());
  const controls = container.querySelector('[data-touring]')!;
  expect(controls.getAttribute('data-touring')).toBe('false');
  act(() => useUiStore.setState({ factsVisible: true }));
  expect(controls.getAttribute('data-touring')).toBe('true');
  act(() => useUiStore.setState({ factsVisible: false }));
  expect(controls.getAttribute('data-touring')).toBe('false');
  act(() => useAtlasStore.setState({ tour: { id: 'tour/test', step: 0, paused: true } }));
  expect(controls.getAttribute('data-touring')).toBe('true');
  act(() => useUiStore.setState({ factsVisible: true }));
  act(() => useUiStore.setState({ factsVisible: false }));
  expect(controls.getAttribute('data-touring')).toBe('true');
  act(() => useAtlasStore.setState({ tour: null }));
  expect(controls.getAttribute('data-touring')).toBe('false');
});

it('keeps a clear control outside the collapsed/hidden legend and preserves selection when cleared', async () => {
  const instance = renderer();
  await mount(instance);
  act(() => instance.emit('classeschange', ['road_mid']));
  const road = legend().querySelector<HTMLButtonElement>('button')!;
  const clear = () =>
    container.querySelector<HTMLButtonElement>('button[aria-label^="Clear legend focus:"]');
  act(() => road.click());
  expect(clear()?.textContent).toContain('Focus: Secondary road');
  expect(clear()?.closest('details')).toBeNull();
  act(() => legend().querySelector('summary')!.click());
  act(() => clear()!.click());
  expect(useUiStore.getState().legendFocus).toBeNull();
  expect(document.activeElement).toBe(legend().querySelector('summary'));
  expect(instance.focus).toHaveBeenLastCalledWith(null);
  act(() => road.click());
  select('place');
  act(() => useUiStore.setState({ factsVisible: true }));
  expect(legend().hidden).toBe(true);
  expect(clear()).not.toBeNull();
  const map = document.createElement('canvas');
  map.tabIndex = 0;
  document.body.append(map);
  act(() => clear()!.click());
  expect(useAtlasStore.getState().selectedId).toBe('place');
  expect(useUiStore.getState().legendFocus).toBeNull();
  expect(document.activeElement).toBe(map);
  expect(clear()).toBeNull();
  map.remove();
});

it('retains selected IDs and updates the clear label when display wording changes', async () => {
  const original = rendererExports.legendEntries;
  let name = 'Secondary road';
  vi.spyOn(rendererExports, 'legendEntries').mockImplementation((...args) =>
    original(...args).map((entry) =>
      entry.id === 'class:road_mid' ? { ...entry, label: name } : entry,
    ),
  );
  const instance = renderer();
  await mount(instance);
  act(() => instance.emit('classeschange', ['road_mid']));
  act(() => legend().querySelector<HTMLButtonElement>('button')!.click());
  expect(useUiStore.getState().legendFocus).toBe('class:road_mid');
  name = 'Translated road';
  act(() => useAtlasStore.setState({ theme: 'light' }));
  expect(useUiStore.getState().legendFocus).toBe('class:road_mid');
  expect(
    container.querySelector('button[aria-label="Clear legend focus: Translated road"]'),
  ).not.toBeNull();
  expect(legend().querySelector('button[aria-pressed="true"]')?.textContent).toContain(name);
});

it('keeps Heritage and Landmark buttons distinct when their translated wording matches', async () => {
  const original = rendererExports.legendEntries;
  vi.spyOn(rendererExports, 'legendEntries').mockImplementation((...args) =>
    original(...args).map((entry) =>
      ['class:marker_landmark', 'class:marker_heritage'].includes(entry.id)
        ? { ...entry, label: 'Translated category' }
        : entry,
    ),
  );
  const instance = renderer();
  await mount(instance);
  act(() => instance.emit('classeschange', ['marker_heritage']));
  const buttons = [...legend().querySelectorAll<HTMLButtonElement>('button')];
  expect(buttons).toHaveLength(2);
  act(() => buttons[0]!.click());
  expect(useUiStore.getState().legendFocus).toBe('class:marker_landmark');
  act(() => buttons[1]!.click());
  expect(useUiStore.getState().legendFocus).toBe('class:marker_heritage');
  expect(buttons[0]!.getAttribute('aria-pressed')).toBe('false');
  expect(buttons[1]!.getAttribute('aria-pressed')).toBe('true');
});

it('publishes focus clearance for sheet layout and removes it on clear and unmount', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    bottom: 100,
  } as DOMRect);
  const instance = renderer();
  await mount(instance);
  const style = document.documentElement.style;
  expect(style.getPropertyValue('--hud-header-bottom')).toBe('100px');
  act(() => instance.emit('classeschange', ['road_mid']));
  act(() => legend().querySelector<HTMLButtonElement>('button')!.click());
  expect(style.getPropertyValue('--focus-header-bottom')).toBe('100px');
  act(() =>
    container
      .querySelector<HTMLButtonElement>('button[aria-label^="Clear legend focus:"]')!
      .click(),
  );
  expect(style.getPropertyValue('--focus-header-bottom')).toBe('');
  act(() => root.render(null));
  expect(style.getPropertyValue('--hud-header-bottom')).toBe('');
});

const mount = async (instance: ReturnType<typeof renderer>) => {
  useAtlasInstance.setState({ atlas: instance.atlas });
  await act(async () => {
    root.render(createElement(Hud, { city: 'test', subdivisionLabel: 'ward' }));
    await Promise.resolve();
  });
};
it('groups agents separately from map features, omits repeated suffixes and hides empty groups', async () => {
  const instance = renderer();
  useLifeStore.setState({ enabled: true });
  await mount(instance);
  act(() => {
    instance.emit('classeschange', ['road_mid', 'water_river']);
    instance.emit('inviewchange', {
      seen: ['details', 'lamps', 'traffic', 'people', 'moods'],
      installations: [],
    });
    instance.emit('folklorechange', true);
    instance.emit('fixtureschange', { streetlights: true, trafficSignals: true, utilities: false });
  });
  const group = (name: string) => legend().querySelector(`section[aria-label="${name}"]`);
  const map = group('Map')!;
  const simulated = group('Simulated')!;
  expect(map.querySelector('h3')?.textContent).toBe('Map');
  expect(map.textContent).toContain('Streetlights');
  expect(map.textContent).toContain('Traffic signals (simulated phases)');
  expect(map.textContent).not.toContain('Folklore');
  expect(simulated.querySelector('h3')?.textContent).toBe('Simulated');
  for (const label of ['Traffic', 'People', 'Moods', 'Folklore'])
    expect(simulated.textContent).toContain(label);
  expect(simulated.textContent).not.toContain('(simulated)');
  expect(simulated.textContent).not.toContain('Streetlights');
  const people = [...simulated.querySelectorAll('button')].find((button) =>
    button.textContent?.includes('People'),
  )!;
  act(() => people.click());
  expect(instance.focus).toHaveBeenLastCalledWith({ classes: [], life: ['people'] });
  expect(container.querySelector('button[aria-label="Clear legend focus: People"]')).not.toBeNull();
  act(() => useLifeStore.setState({ enabled: false }));
  expect(group('Simulated')).toBeNull();
  expect(group('Map')).not.toBeNull();
  expect(useUiStore.getState().legendFocus).toBeNull();
  expect(instance.focus).toHaveBeenLastCalledWith(null);
});

it('shows what vendors sold in its own colors', async () => {
  const instance = renderer();
  useLifeStore.setState({ enabled: true });
  await mount(instance);
  act(() => instance.emit('inviewchange', { seen: ['cup', 'cone', 'egg'], installations: [] }));
  const spans = [...legend().querySelectorAll<HTMLElement>('[aria-hidden="true"] span')];
  expect(spans.map((span) => span.textContent).join('')).toBe('O%%%0');
  expect(new Set(spans.map((span) => span.style.color)).size).toBe(5);
});

it("shows the map's characters beside each entry, turning with the zoom and the latitude", async () => {
  const instance = renderer();
  const sample = (name: string) =>
    [...legend().querySelectorAll('li')]
      .find((item) => item.textContent?.includes(name))!
      .querySelector<HTMLElement>('[aria-hidden="true"]')!;
  useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 17 } });
  await mount(instance);
  act(() => instance.emit('classeschange', ['building', 'road_major']));
  expect(sample('Building').textContent).toBe('####');
  expect(sample('Building').style.color).not.toBe('');
  expect(sample('Major road').textContent).toBe('__/__');
  act(() => useAtlasStore.setState({ camera: { lng: 0, lat: 60, zoom: 17 } }));
  expect(sample('Building').textContent).not.toBe('####');
  expect(sample('Major road').textContent).toMatch(/^\|.+\|$/);
});

it('shows folklore at z15 and drops visibility on Life off, events and renderer replacement', async () => {
  const instance = renderer();
  useLifeStore.setState({ enabled: true });
  useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 15 } });
  await mount(instance);
  const shown = () => labels().some((l) => l?.includes('Folklore'));
  expect(shown()).toBe(false);
  act(() => instance.emit('folklorechange', true));
  expect(shown()).toBe(true);
  act(() => useLifeStore.setState({ enabled: false }));
  expect(shown()).toBe(false);
  act(() => useLifeStore.setState({ enabled: true }));
  act(() => instance.emit('folklorechange', false));
  expect(shown()).toBe(false);
  act(() => instance.emit('folklorechange', true));
  const next = renderer();
  await mount(next);
  expect(shown()).toBe(false);
  act(() => instance.emit('folklorechange', true));
  expect(shown()).toBe(false);
});

it('toggles folklore focus and clears it when spirits disappear', async () => {
  const instance = renderer();
  useLifeStore.setState({ enabled: true });
  await mount(instance);
  act(() => instance.emit('folklorechange', true));
  const button = [...legend().querySelectorAll('button')].find((b) =>
    b.textContent?.includes('Folklore'),
  )!;
  expect(button.getAttribute('aria-pressed')).toBe('false');
  act(() => button.click());
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(useUiStore.getState().legendFocus).toBe('info:folklore');
  expect(instance.focus).toHaveBeenLastCalledWith({ classes: [], life: [], folklore: true });
  act(() => button.click());
  expect(instance.focus).toHaveBeenLastCalledWith(null);
  expect(useUiStore.getState().legendFocus).toBeNull();
  act(() => button.click());
  act(() => instance.emit('folklorechange', false));
  expect(useUiStore.getState().legendFocus).toBeNull();
  expect(instance.focus).toHaveBeenLastCalledWith(null);
  expect(button.isConnected).toBe(false);
});

it('updates the mood legend when emoji is toggled without replacing the atlas', async () => {
  const instance = renderer();
  useLifeStore.setState({ enabled: true });
  await mount(instance);
  act(() => instance.emit('inviewchange', { seen: ['moods'], installations: [] }));
  const moods = () => labels().some((label) => /moods/i.test(label ?? ''));
  expect(moods()).toBe(true);
  act(() => useEmojiStore.setState({ enabled: false }));
  expect(moods()).toBe(false);
  act(() => useEmojiStore.setState({ enabled: true }));
  expect(moods()).toBe(true);
  expect(useAtlasInstance.getState().atlas).toBe(instance.atlas);
});

it('toggles one focus, retains it through collapse and panels, and clears missing entries or atlas swaps', async () => {
  const instance = renderer();
  await mount(instance);
  act(() => instance.emit('classeschange', ['road_mid', 'water_river']));
  const buttons = () => [...legend().querySelectorAll<HTMLButtonElement>('button')];
  const road = buttons().find((button) => /road/i.test(button.textContent ?? ''))!;
  expect(road).toBeDefined();
  act(() => road.click());
  expect(road.getAttribute('aria-pressed')).toBe('true');
  expect(instance.focus).toHaveBeenLastCalledWith({ classes: ['road_mid'], life: [] });
  const key = useUiStore.getState().legendFocus;
  act(() => legend().querySelector('summary')!.click());
  select('place');
  select(null);
  expect(useUiStore.getState().legendFocus).toBe(key);
  act(() => road.click());
  expect(useUiStore.getState().legendFocus).toBeNull();
  act(() => road.click());
  act(() => instance.emit('classeschange', ['water_river']));
  expect(useUiStore.getState().legendFocus).toBeNull();
  act(() => buttons()[0]!.click());
  const next = renderer();
  act(() => useAtlasInstance.setState({ atlas: next.atlas }));
  expect(useUiStore.getState().legendFocus).toBeNull();
  expect(instance.focus).toHaveBeenLastCalledWith(null);
  expect(next.focus).toHaveBeenLastCalledWith(null);
});

it('retains fixture entries and the collapsed preference after a panel closes without new events', async () => {
  const instance = renderer();
  await mount(instance);
  act(() => {
    instance.emit('fixtureschange', { streetlights: true, trafficSignals: true, utilities: false });
    instance.emit('classeschange', ['road_mid']);
    instance.emit('inviewchange', { seen: ['details', 'lamps'], installations: [] });
    instance.emit('lightschange', true);
  });
  expect(labels().join(' ')).toContain('Streetlights');
  expect(labels().join(' ')).toContain('Traffic signals');
  const before = labels();
  act(() => {
    legend().querySelector('summary')!.click();
  });
  // Flush the native details toggle event before opening the panel.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(legend().open).toBe(false);
  select('place');
  expect(legend().hidden).toBe(false);
  act(() => useUiStore.setState({ factsVisible: true }));
  expect(legend().hidden).toBe(true);
  act(() => useUiStore.setState({ factsVisible: false }));
  expect(useAtlasStore.getState().selectedId).toBe('place');
  expect(legend().hidden).toBe(false);
  act(() => useUiStore.setState({ factsVisible: true }));
  expect(legend().hidden).toBe(true);
  select(null);
  act(() => useUiStore.setState({ factsVisible: false }));
  expect(legend().hidden).toBe(false);
  expect(legend().open).toBe(false);
  expect(labels()).toEqual(before);
});

it('replaces focus, updates merged descriptors and clears Life focus when Life is disabled', async () => {
  const instance = renderer();
  useLifeStore.setState({ enabled: true });
  await mount(instance);
  const button = (name: string) =>
    [...legend().querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.textContent?.endsWith(name),
    )!;
  act(() => {
    instance.emit('classeschange', ['building_school', 'road_mid']);
    instance.emit('inviewchange', { seen: ['vendors'], installations: [] });
  });
  act(() => button('School').click());
  const label = useUiStore.getState().legendFocus;
  act(() => instance.emit('classeschange', ['building_school', 'marker_school', 'road_mid']));
  expect(useUiStore.getState().legendFocus).toBe(label);
  expect(instance.focus.mock.calls.at(-1)![0]?.classes).toContain('marker_school');
  act(() => button('Street vendors').click());
  expect(button('School').getAttribute('aria-pressed')).toBe('false');
  expect(button('Street vendors').getAttribute('aria-pressed')).toBe('true');
  act(() =>
    instance.emit('fixtureschange', { streetlights: true, trafficSignals: true, utilities: true }),
  );
  expect(button('Streetlights')).toBeUndefined();
  expect(button('Utility poles and wires (illustrative)')).toBeUndefined();
  act(() => useLifeStore.setState({ enabled: false }));
  expect(useUiStore.getState().legendFocus).toBeNull();
  expect(instance.focus).toHaveBeenLastCalledWith(null);
});

it('lists only what the renderer sees: nothing before it has looked, and no boat inland', async () => {
  const instance = renderer();
  useLifeStore.setState({ enabled: true });
  await mount(instance);
  const has = (name: string) => labels().some((label) => label?.includes(name));
  expect(labels()).toEqual([]);
  act(() => {
    instance.emit('classeschange', ['park', 'tree_crown']);
    instance.emit('inviewchange', { seen: ['people', 'pets'], installations: [] });
  });
  expect(has('People')).toBe(true);
  expect(has('Cats and dogs')).toBe(true);
  for (const absent of ['Boat', 'Street vendors', 'Birds', 'Traffic', 'Moods'])
    expect(has(absent), absent).toBe(false);
  act(() => instance.emit('inviewchange', { seen: ['boats'], installations: [] }));
  expect(has('Boat')).toBe(true);
  expect(has('People')).toBe(false);
  // Whoever is lit up may leave the screen and come back without the light going out.
  act(() => legend().querySelector<HTMLButtonElement>('section:last-of-type button')!.click());
  expect(useUiStore.getState().legendFocus).toBe('life:boats');
  act(() => instance.emit('inviewchange', { seen: [], installations: [] }));
  expect(useUiStore.getState().legendFocus).toBe('life:boats');
  expect(has('Boat')).toBe(true);
  act(() => legend().querySelector<HTMLButtonElement>('section:last-of-type button')!.click());
  expect(has('Boat')).toBe(false);
  // Another map starts with nothing of this one's.
  act(() => instance.emit('inviewchange', { seen: ['birds'], installations: [] }));
  act(() => useAtlasInstance.setState({ atlas: renderer().atlas }));
  expect(labels()).toEqual([]);
});

it('hands the keyboard to the summary when the row it is on goes', async () => {
  const instance = renderer();
  useLifeStore.setState({ enabled: true });
  await mount(instance);
  const row = (name: string) =>
    [...legend().querySelectorAll('button')].find((button) => button.textContent?.endsWith(name))!;
  const see = (...seen: InView['seen']) =>
    act(() => instance.emit('inviewchange', { seen, installations: [] }));
  const summary = legend().querySelector('summary');
  see('birds', 'boats');
  act(() => row('Birds').focus());
  see('boats');
  expect(document.activeElement).toBe(summary);
  // Lit up, it stays while the boats are gone, and goes as it is put out, on the row or by Escape.
  for (const putOut of [
    () => row('Boat').click(),
    () => useUiStore.setState({ legendFocus: null }),
  ]) {
    see('boats');
    act(() => row('Boat').focus());
    act(() => row('Boat').click());
    see();
    expect(document.activeElement).toBe(row('Boat'));
    act(putOut);
    expect(row('Boat')).toBeUndefined();
    expect(document.activeElement).toBe(summary);
  }
  // The keyboard was elsewhere, and stays there.
  see('birds');
  act(() => row('Birds').focus());
  act(() => row('Birds').blur());
  see();
  expect(document.activeElement).toBe(document.body);
});

it('receives fixture changes while hidden and forgets the old atlas when replaced', async () => {
  const previous = renderer();
  await mount(previous);
  act(() => previous.emit('inviewchange', { seen: [], installations: [] }));
  act(() =>
    previous.emit('fixtureschange', {
      streetlights: true,
      trafficSignals: false,
      utilities: false,
    }),
  );
  select('place');
  act(() =>
    previous.emit('fixtureschange', {
      streetlights: false,
      trafficSignals: true,
      utilities: false,
    }),
  );
  select(null);
  expect(labels().join(' ')).not.toContain('Streetlights');
  expect(labels().join(' ')).toContain('Traffic signals');

  select('place');
  const next = renderer();
  act(() => useAtlasInstance.setState({ atlas: next.atlas }));
  expect(previous.listeners.get('fixtureschange')?.size).toBe(0);
  select(null);
  expect(labels().join(' ')).not.toContain('Traffic signals');
  act(() => next.emit('inviewchange', { seen: [], installations: [] }));
  act(() =>
    next.emit('fixtureschange', { streetlights: true, trafficSignals: false, utilities: false }),
  );
  expect(labels().join(' ')).toContain('Streetlights');
  expect(labels().join(' ')).not.toContain('Traffic signals');
});
