import type { Atlas } from '@atlas/renderer';
import {
  eventOccurrence,
  eventTime,
  SPEECH_ZOOM,
  type CameraState,
  type ClimateConfig,
  type MountainConfig,
  type MountainFall,
  type MountainRain,
  type TideNow,
  type RuntimeDialogueCatalog,
  type RuntimeSeasonConfig,
  type RuntimeStreetWorks,
  type Tour,
  type RainKind,
} from '@atlas/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOW_SCREEN, MOUSE, SMALL_SCREEN, WIDE_SCREEN } from '@/lib/screen';
import { useEmojiStore } from '@/state/emoji';
import { useFlashlightStore } from '@/state/flashlight';
import { useLifeStore } from '@/state/life';
import { menuControls, useMenuStore, type MenuTab } from '@/state/menu';
import { useQualityStore } from '@/state/quality';
import { useSoundStore } from '@/state/sound';
import { useSpeechStore } from '@/state/speech';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from '@/state/store';
import { useTiltStore } from '@/state/tilt';
import { timelineControls, useTimelineStore } from '@/state/timeline';
import { useTourStore } from '@/state/tour';
import { useUiStore } from '@/state/ui';
import { historyFixture } from './history-fixtures.test-utils';
import { MapMenu } from './MapMenu';
import { eventFixtures } from './procession-fixtures.test-utils';

vi.mock('next/dynamic', async () => {
  const { TourList } = await import('./TourList');
  return { default: () => TourList };
});

const DESKTOP = 1280;
const PHONE = 390;
const seasons: RuntimeSeasonConfig[] = [
  {
    id: 'feast',
    title: { en: 'Feast' },
    window: { from: { month: 9, day: 1 }, to: { month: 9, day: 30 } },
  },
  {
    id: 'winter',
    title: { en: 'Winter' },
    window: { from: { month: 12, day: 1 }, to: { month: 12, day: 31 } },
  },
];
const climate: ClimateConfig = {
  wind: [],
  default: { from: 90, strength: 'breeze' },
  source: 'Synthetic',
  rivers: { level: [1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 1], source: 'Synthetic' },
};
/** Clear in the morning and in cloud all afternoon, but in January. */
const mountain: MountainConfig = {
  name: { en: 'Mount Sample', fil: 'Bundok Sample' },
  view: { lat: 1.5, lng: 2.5, zoom: 15 },
  foot: 100,
  clouds: {
    hours: [
      [7, 0.05, 1500],
      [12, 0.7, 900],
      [17, 0.7, 900],
    ],
    months: [0.2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    cap: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  source: 'Synthetic',
};
const dialogue: RuntimeDialogueCatalog = {
  native: { code: 'bcl', label: 'Bikol' },
  translations: [{ code: 'en', label: 'English' }],
};
const tour: Tour = {
  id: 'tour/walk',
  title: { en: 'Walk' },
  status: 'draft',
  steps: [{ camera: { lat: 0, lng: 0, zoom: 16 }, duration_ms: 4000, narration: { en: 'Here' } }],
};
const timing = eventOccurrence(eventFixtures[0]!.schedule, new Date('2026-06-01'));
/** A replay of an event, by default the 12:00 to 16:00 procession, at its start. */
const run = (progress = 0, id = 'street') => ({
  id,
  live: false,
  progress,
  time: eventTime(timing, progress),
});

let container: HTMLDivElement, map: HTMLCanvasElement, root: Root;
let media: { width: number; low: boolean; reduced: boolean; mouse: boolean };
const mediaListeners = new Set<() => void>();
const stopProcession = vi.fn(() => useUiStore.setState({ procession: null }));

const mount = async (width: number, more: Partial<ClimateConfig> = {}) => {
  media.width = width;
  await act(async () => {
    root.render(
      <MapMenu
        city="test"
        subdivisionLabel="district"
        hasTours
        seasons={seasons}
        climate={{ ...climate, ...more }}
        timezone="Asia/Manila"
        dialogue={dialogue}
      />,
    );
    await Promise.resolve();
  });
};

/** What a screen reader calls a button: its text without the key hints, the marks and the boxes. */
const nameOf = (button: Element) =>
  [...button.childNodes]
    .filter((node) => !(node instanceof Element && node.ariaHidden === 'true'))
    .map((node) => node.textContent)
    .join('')
    .trim();
const buttons = () => [...container.querySelectorAll('button')];
const names = () => buttons().map(nameOf);
/** What is in each part of the menu. */
const PARTS: Record<MenuTab, string[]> = {
  time: ['Time', 'Wind', 'Rain', 'Month', 'Season', '▶'],
  life: ['Life', 'Sound', 'Speech', 'Emoji', 'Speech translation'],
  explore: [
    ...['Go there', 'Let it rain', 'See the river', 'See the rivers mix', 'See the falls'],
    ...['See Upper Falls', 'See Lower Falls', 'See the boats', 'Turn the tide'],
    ...['Brownout', 'House fire'],
  ],
  map: ['Quality', 'Tilt', 'Coordinates', 'Flashlight', 'Copy link to this view'],
};
/** Bring it on show, as a visitor does with a click on its tab. */
const lookFor = (name: string) => {
  const part = Object.entries(PARTS).find(([, names]) =>
    names.includes(name.startsWith('▶') ? '▶' : name),
  );
  if (part) act(() => useMenuStore.setState({ tab: part[0] as MenuTab }));
};
const has = (name: string) => {
  lookFor(name);
  return names().includes(name);
};
const button = (name: string) => {
  lookFor(name);
  return buttons().find((b) => nameOf(b) === name)!;
};
const click = (name: string) => {
  // Outside act, which holds back what looking for it opens.
  const found = button(name);
  act(() => found.click());
};
const focus = (element: HTMLElement) => act(() => element.focus());
const group = (label: string) => {
  lookFor(label);
  return container.querySelector(`[role=radiogroup][aria-label="${label}"]`);
};
const radio = (label: string, option: string) =>
  [...(group(label)?.querySelectorAll('label') ?? [])]
    .find((l) => l.textContent === option)!
    .querySelector('input')!;
const pick = (label: string, option: string) => {
  const input = radio(label, option);
  act(() => input.click());
};
const search = () => container.querySelector<HTMLInputElement>('[role=combobox]')!;
const described = (element: Element | null) =>
  document.getElementById(element?.getAttribute('aria-describedby') ?? '')?.textContent;
/** The panel is up when its settings are, whatever the button says. */
const shown = () => {
  const open = container.querySelector('[role=tablist]') !== null;
  expect(button('Menu').ariaExpanded).toBe(String(open));
  return open;
};
const toursListed = () => container.querySelector('ul[aria-label=Tours]') !== null;

/** Press a key where the focus is. True when the menu kept it from the map's own shortcuts. */
const press = (key: string, modifiers: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
  act(() => void document.activeElement!.dispatchEvent(event));
  return event.defaultPrevented;
};
const mediaChanged = (next: Partial<typeof media>) =>
  act(() => {
    Object.assign(media, next);
    for (const changed of mediaListeners) changed();
  });
/** Whether it is dark on the map, what falls there, and the clouds and the rain on the mountain. */
let sky: {
  dark: boolean;
  falls?: RainKind | 'overcast';
  clouds: boolean;
  rain: MountainRain | null;
  tide: TideNow | null;
};
const skyListeners = new Map<string, Set<() => void>>();
const skyChanged = (next: Partial<typeof sky>) =>
  act(() => {
    Object.assign(sky, next);
    for (const listeners of skyListeners.values()) for (const changed of listeners) changed();
  });
const [flyTo, rainOnMountain, turnTide] = [vi.fn(), vi.fn(), vi.fn()];
const pointerDown = (target: Element) =>
  act(() => void target.dispatchEvent(new Event('pointerdown', { bubbles: true })));

beforeEach(() => {
  sky = { dark: true, clouds: true, rain: null, tide: null };
  skyListeners.clear();
  media = { width: DESKTOP, low: false, reduced: false, mouse: true };
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      if (query === SMALL_SCREEN) return media.width <= 640;
      if (query === LOW_SCREEN) return media.low;
      if (query === MOUSE) return media.mouse;
      return query === WIDE_SCREEN ? media.width >= 1024 : media.reduced;
    },
    addEventListener: (_: string, listener: () => void) => mediaListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => mediaListeners.delete(listener),
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  // The search index never arrives.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  );
  localStorage.clear();
  for (const mock of [stopProcession, flyTo, rainOnMountain, turnTide]) mock.mockClear();
  useAtlasStore.setState({ ...initialAtlasState(), camera: { lng: 0, lat: 0, zoom: 19 } });
  useAtlasInstance.setState({
    atlas: {
      on: (event: string, changed: () => void) => {
        const listeners = skyListeners.get(event) ?? new Set();
        skyListeners.set(event, listeners.add(changed));
        return () => listeners.delete(changed);
      },
      getStats: () => ({ quality: { choice: 'auto', tier: 0, name: 'high' } }),
      getRain: () => sky.falls,
      isBurning: () => false,
      isBrownout: () => false,
      isDark: () => sky.dark,
      getMountainRain: () => sky.rain,
      canRainOnMountain: () => sky.clouds,
      rainOnMountain,
      getTide: () => sky.tide,
      turnTide,
      flyTo,
      setHighlighted: vi.fn(),
      stopProcession,
    } as unknown as Atlas,
  });
  useMenuStore.setState({ open: null, tab: 'time', coordinates: false });
  useLifeStore.setState({
    enabled: true,
    time: 'live',
    wind: 'live',
    rain: 'live',
    season: 'auto',
    month: undefined,
  });
  useQualityStore.setState({ choice: 'auto' });
  useTiltStore.setState({ choice: 0 });
  useSoundStore.setState({ enabled: false });
  useSpeechStore.setState({ enabled: true, translation: null });
  useEmojiStore.setState({ enabled: true });
  useFlashlightStore.setState({ enabled: true });
  useTourStore.setState({ tours: [tour], dataStatus: 'ready', menuOpen: false });
  useUiStore.setState({ processions: [], procession: null, factsVisible: false });
  map = document.createElement('canvas');
  map.tabIndex = 0;
  container = document.createElement('div');
  document.body.append(map, container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  map.remove();
  useAtlasInstance.setState({ atlas: null });
  timelineControls.configure(null, false);
  vi.unstubAllGlobals();
});

it.each([
  { width: 1024, saved: null, open: true },
  { width: 1023, saved: null, open: false },
  { width: 1280, saved: 'closed', open: false },
  { width: 800, saved: 'open', open: true },
  { width: 640, saved: 'open', open: false },
])(
  'at $width px with $saved saved, starts open: $open, and remembers each choice off phones',
  async ({ width, saved, open }) => {
    if (saved) localStorage.setItem('atlas.menu', saved);
    await mount(width);
    expect(shown()).toBe(open);
    for (const next of [!open, open]) {
      click('Menu');
      expect(shown()).toBe(next);
      const choice = next ? 'open' : 'closed';
      expect(localStorage.getItem('atlas.menu')).toBe(width > 640 ? choice : saved);
    }
  },
);

it('opens and closes with M, except while typing or with a modifier, and keeps the focus', async () => {
  await mount(DESKTOP);
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'repeat'])
    expect(press('m', { [modifier]: true })).toBe(false);
  focus(search());
  expect(press('m')).toBe(false);
  expect(shown()).toBe(true);
  focus(radio('Time', 'Live'));
  expect(press('m')).toBe(true);
  expect(shown()).toBe(false);
  expect(document.activeElement).toBe(button('Menu'));
  focus(map);
  press('M', { shiftKey: true });
  expect(shown()).toBe(true);
  expect(document.activeElement).toBe(map);
});

it('switches the flashlight with F too, open or closed, where a mouse can carry it', async () => {
  await mount(DESKTOP);
  const lit = () => useFlashlightStore.getState().enabled;
  expect(button('Flashlight').getAttribute('aria-keyshortcuts')).toBe('F');
  focus(map);
  expect(press('f')).toBe(true);
  expect([lit(), button('Flashlight').ariaPressed]).toEqual([false, 'false']);
  click('Menu');
  press('F', { shiftKey: true });
  expect(lit()).toBe(true);
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'repeat'])
    press('f', { [modifier]: true });
  focus(search());
  expect(press('f')).toBe(false);
  expect(lit()).toBe(true);

  // Life or not is nothing to it, but it needs a mouse, from close up, and says so.
  click('Menu');
  focus(map);
  act(() => useLifeStore.setState({ enabled: false }));
  expect(button('Flashlight').disabled).toBe(false);
  act(() => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 16.9 } }));
  expect(button('Flashlight').disabled).toBe(true);
  expect(described(button('Flashlight'))).toBe('Zoom in to z 17 for the flashlight.');
  press('f');
  act(() => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 17 } }));
  expect(described(button('Flashlight'))).toBeUndefined();
  skyChanged({ dark: false });
  expect(described(button('Flashlight'))).toBe('The flashlight shines after dark.');
  expect(button('Flashlight').disabled).toBe(false);
  mediaChanged({ mouse: false });
  expect(has('Flashlight')).toBe(false);
  press('f');
  expect(lit()).toBe(true);
});

it('sets the time, wind, month, season, quality and tilt in one click, and flips each toggle', async () => {
  await mount(DESKTOP);
  pick('Time', '12:00');
  pick('Rain', 'Storm');
  pick('Month', 'Apr');
  pick('Season', 'Winter');
  pick('Quality', 'Low');
  expect(radio('Tilt', 'Off').checked).toBe(true);
  pick('Tilt', 'On');
  expect(useLifeStore.getState()).toMatchObject({
    time: 'noon',
    wind: 'storm',
    month: 4,
    season: 'winter',
  });
  expect(useQualityStore.getState().choice).toBe('low');
  expect(useTiltStore.getState().choice).toBe(15);
  expect(localStorage.getItem('atlas.tilt')).toBe('15');
  expect(radio('Time', '12:00').checked).toBe(true);
  expect(radio('Time', 'Live').checked).toBe(false);

  pick('Speech translation', 'English');
  expect(useSpeechStore.getState().translation).toBe('en');
  // Life last: speech and emoji need it.
  for (const [name, store] of [
    ['Sound', useSoundStore],
    ['Speech', useSpeechStore],
    ['Emoji', useEmojiStore],
    ['Flashlight', useFlashlightStore],
    ['Life', useLifeStore],
  ] as const) {
    const before = store.getState().enabled;
    expect(button(name).ariaPressed).toBe(String(before));
    click(name);
    expect(store.getState().enabled).toBe(!before);
    expect(button(name).ariaPressed).toBe(String(!before));
  }
});

it('gives its place to the tours, and on desktop stays open while the map is used', async () => {
  await mount(DESKTOP);
  click('Tours');
  expect(toursListed()).toBe(true);
  expect(shown()).toBe(false);
  click('Tours');
  expect(shown()).toBe(true);
  // The Menu button brings it back even if it was closed.
  click('Menu');
  click('Tours');
  click('Menu');
  expect(toursListed()).toBe(false);
  expect(shown()).toBe(true);

  click('Tours');
  pointerDown(container.querySelector('ul[aria-label=Tours]')!);
  expect(toursListed()).toBe(true);
  pointerDown(map);
  expect(toursListed()).toBe(false);
  expect(shown()).toBe(true);
  pointerDown(map);
  act(() => useUiStore.setState({ factsVisible: true }));
  press('/');
  expect(document.activeElement).toBe(search());
  expect(shown()).toBe(true);
  // Tab passes through the search on its way to the list; a search takes its place.
  click('Tours');
  focus(search());
  expect(toursListed()).toBe(true);
  pointerDown(search());
  expect(toursListed()).toBe(false);
  // Closing around the focus, as when a tour starts, the list leaves it to the map.
  click('Tours');
  focus(container.querySelector<HTMLElement>('ul[aria-label=Tours] button')!);
  act(() => useTourStore.setState({ menuOpen: false }));
  expect(document.activeElement).toBe(map);
});

it('on phones, makes way for the map, the search and whatever opens next', async () => {
  await mount(PHONE);
  click('Menu');
  pointerDown(radio('Time', 'Live'));
  expect(shown()).toBe(true);
  pointerDown(map);
  expect(shown()).toBe(false);
  click('Menu');
  focus(search());
  expect(shown()).toBe(true);
  pointerDown(search());
  expect(shown()).toBe(false);
  click('Menu');
  focus(radio('Time', 'Live'));
  focus(map);
  expect(shown()).toBe(false);
  click('Menu');
  // Not a replay: it happens at its own time, with nothing to stop.
  act(() => useUiStore.setState({ procession: { ...run(), live: true } }));
  expect(shown()).toBe(true);
  const sheets = [
    () => useAtlasStore.setState({ tour: { id: 'ride', step: 0, paused: false } }),
    () => useAtlasStore.setState({ tour: { id: 'walk', step: 0, paused: false } }),
    () => useUiStore.setState({ factsVisible: true }),
    () => useAtlasStore.setState({ timelineOpen: true }),
    () => useUiStore.setState({ procession: run() }),
    () => useUiStore.setState({ procession: run(0, 'cathedral') }),
  ];
  for (const open of sheets) {
    act(open);
    expect(shown()).toBe(false);
    // The sheets already there leave it open.
    click('Menu');
    expect(shown()).toBe(true);
  }
  act(() => useAtlasStore.setState({ tour: { id: 'walk', step: 1, paused: false } }));
  act(() => useUiStore.setState({ factsVisible: false, procession: run(0.5, 'cathedral') }));
  expect(shown()).toBe(true);
});

it('makes way for the timeline on a low screen, which is not the choice it remembers', async () => {
  await mount(DESKTOP);
  mediaChanged({ low: true });
  act(() => useUiStore.setState({ factsVisible: true }));
  expect(shown()).toBe(true);
  act(() => useAtlasStore.setState({ timelineOpen: true }));
  expect(shown()).toBe(false);
  expect(localStorage.getItem('atlas.menu')).toBeNull();
});

it('makes way for a story, and comes back when the timeline closes', async () => {
  timelineControls.configure('test', true);
  await mount(DESKTOP);
  act(() => useAtlasStore.setState({ timelineOpen: true }));
  expect(shown()).toBe(true);
  act(() => useAtlasStore.setState({ selectedId: 'moment/flood' }));
  expect(shown()).toBe(false);
  // The next story leaves it as the visitor wants it.
  click('Menu');
  act(() => useAtlasStore.setState({ selectedId: 'moment/fire' }));
  expect(shown()).toBe(true);
  act(() => menuControls.hide());
  act(() => timelineControls.close());
  expect(shown()).toBe(true);
});

it('goes back to what it was left at when the window is widened from the width of a phone', async () => {
  await mount(PHONE);
  mediaChanged({ width: DESKTOP });
  expect(shown()).toBe(true);
  click('Menu');
  mediaChanged({ width: PHONE });
  click('Menu');
  expect(shown()).toBe(true);
  mediaChanged({ width: DESKTOP });
  expect(shown()).toBe(false);
});

it('has nothing to open without a map', async () => {
  useAtlasStore.setState({ camera: null });
  timelineControls.configure('test', true);
  await mount(DESKTOP);
  expect(shown()).toBe(false);
  expect(button('Menu').disabled).toBe(true);
  expect(names()).not.toContain('Timeline');
  expect(press('m')).toBe(false);
  expect(localStorage.getItem('atlas.menu')).toBeNull();
  act(() => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 17 } }));
  expect(shown()).toBe(true);
});

it('takes Escape for the tours, and for the menu only on phones', async () => {
  await mount(DESKTOP);
  focus(radio('Time', 'Live'));
  expect(press('Escape')).toBe(false);
  expect(shown()).toBe(true);
  click('Tours');
  focus(container.querySelector<HTMLElement>('ul[aria-label=Tours] button')!);
  expect(press('Escape')).toBe(true);
  expect(toursListed()).toBe(false);
  expect(document.activeElement).toBe(button('Tours'));

  await mount(PHONE);
  click('Menu');
  focus(radio('Time', 'Live'));
  expect(press('Escape')).toBe(true);
  expect(shown()).toBe(false);
  expect(document.activeElement).toBe(button('Menu'));
  expect(press('Escape')).toBe(false);
});

it('counts each pick of a sunrise or sunset, once more of the same too, and of an hour once', async () => {
  await mount(DESKTOP);
  const picks = (option: string) => {
    pick('Time', option);
    const { time, picked } = useLifeStore.getState();
    return [time, picked! - before];
  };
  const before = useLifeStore.getState().picked ?? 0;
  expect(picks('Sunset')).toEqual(['sunset', 1]);
  expect(picks('Sunset')).toEqual(['sunset', 2]);
  expect(picks('Sunrise')).toEqual(['sunrise', 3]);
  expect(picks('12:00')).toEqual(['noon', 4]);
  expect(picks('12:00')).toEqual(['noon', 4]);
  expect([...group('Time')!.querySelectorAll('label')].map((l) => l.textContent)).toEqual([
    'Live',
    '02:00',
    '06:00',
    'Sunrise',
    '08:00',
    '12:00',
    '15:00',
    'Sunset',
    '18:00',
    '22:00',
  ]);
  expect(radio('Time', 'Sunset').title).toContain('Watch the sun go down');
  picks('Sunset');
  click('Menu');
  expect(container.textContent).toContain('Showing Sunset');
});

it('while closed, says what is not live and takes it all back in one click', async () => {
  await mount(DESKTOP);
  const status = () =>
    [...container.querySelectorAll('p')].find((p) => p.textContent.startsWith('Showing'))
      ?.textContent;
  act(() => useLifeStore.setState({ time: 'night', wind: 'storm', month: 4, season: 'winter' }));
  expect(status()).toBeUndefined();
  click('Menu');
  expect(status()).toBe('Showing 22:00 · storm · April · Winter');
  act(() => useLifeStore.setState({ time: 1430 }));
  expect(status()).toBe('Showing 23:50 · storm · April · Winter');
  act(() => useLifeStore.setState({ time: 'live' }));
  expect(status()).toBe('Showing storm · April · Winter');
  focus(button('Back to live'));
  click('Back to live');
  expect(useLifeStore.getState()).toMatchObject({ time: 'live', wind: 'live', season: 'auto' });
  expect(useLifeStore.getState().month).toBeUndefined();
  expect(status()).toBeUndefined();
  expect(document.activeElement).toBe(map);
  act(() => useLifeStore.setState({ rain: 'sunshower' }));
  expect(status()).toBe('Showing rain: in sunshine');
  act(() => useLifeStore.setState({ rain: 'live' }));
  // What the line leaves out stays as it was chosen.
  media.reduced = true;
  act(() => useLifeStore.setState({ time: 'dawn', wind: 'gusty' }));
  expect(status()).toBe('Showing 06:00');
  click('Back to live');
  expect(useLifeStore.getState()).toMatchObject({ time: 'live', wind: 'gusty' });
});

it('has the hour of a season as one more choice, in order, until another is chosen', async () => {
  useLifeStore.setState({ time: 1140 });
  await mount(DESKTOP);
  const times = () => [...group('Time')!.querySelectorAll('label')].map((l) => l.textContent);
  expect(times()).toEqual([
    ...['Live', '02:00', '06:00', 'Sunrise', '08:00', '12:00', '15:00', 'Sunset', '18:00'],
    ...['19:00', '22:00'],
  ]);
  expect(radio('Time', '19:00').checked).toBe(true);
  pick('Time', '22:00');
  expect(useLifeStore.getState().time).toBe('night');
  expect(times()).not.toContain('19:00');
});

it('names a month that only moves street works on, and only where there are any', () => {
  media.width = DESKTOP;
  const hours = { from: 7, to: 17 };
  const status = () => container.textContent.includes('Showing April');
  const show = (streetWorks: RuntimeStreetWorks) =>
    act(() =>
      root.render(
        <MapMenu city="test" subdivisionLabel="district" hasTours streetWorks={streetWorks} />,
      ),
    );
  act(() => useLifeStore.setState({ month: 4 }));
  show({ repairs: { hours, share: 0.4 } });
  click('Menu');
  expect(status()).toBe(true);
  act(() => {
    timelineControls.configure('test', true);
    useTimelineStore.setState({ history: historyFixture, status: 'ready' });
    timelineControls.toStop(4);
  });
  expect(status()).toBe(false);
  act(() => timelineControls.toPresent());
  expect(status()).toBe(true);
  show({ collection: { hours } });
  expect(status()).toBe(false);
});

it('says why the wind, life, speech, emoji and events cannot be used', async () => {
  useUiStore.setState({ processions: [{ ...eventFixtures[0]!, season: undefined }] });
  await mount(DESKTOP);
  const events = () => {
    lookFor('▶');
    return container.querySelector('[role=group][aria-label=Events] p')?.textContent;
  };
  const bubbles = () => {
    expect(button('Speech').disabled).toBe(button('Emoji').disabled);
    expect(described(button('Speech'))).toBe(described(button('Emoji')));
    expect(group('Speech translation') === null).toBe(button('Emoji').disabled);
    return described(button('Emoji'));
  };
  expect(bubbles()).toBeUndefined();
  expect(events()).toBeUndefined();

  act(() => useAtlasStore.getState().setCamera({ zoom: SPEECH_ZOOM - 1 }));
  expect(bubbles()).toBe(`Zoom in to z ${SPEECH_ZOOM} for speech and emoji.`);
  click('Life');
  expect(bubbles()).toBe('Speech and emoji need Life on.');
  expect(events()).toBe('Turn Life on to play one.');
  expect(button('▶ Illustrative event').disabled).toBe(true);
  click('Life');

  mediaChanged({ reduced: true });
  expect(bubbles()).toBe('Life is off while your system asks for reduced motion.');
  expect(described(button('Life'))).toBe(bubbles());
  expect(button('Life').disabled).toBe(true);
  expect(button('Life').ariaPressed).toBe('false');
  expect(useLifeStore.getState().enabled).toBe(true);
  expect(events()).toBe('Off while your system asks for reduced motion.');
  expect(described(group('Wind'))).toBe('Still while your system asks for reduced motion.');
  expect(radio('Wind', 'Gusty').disabled).toBe(true);
  expect(described(group('Rain'))).toBe('None while your system asks for reduced motion.');
  expect(radio('Time', '22:00').disabled).toBe(false);
});

it('names the rain that falls, and says why none does', async () => {
  await mount(DESKTOP);
  const note = () => described(group('Rain'));
  const fall = (falls: RainKind | 'overcast') => skyChanged({ falls });
  expect(note()).toBeUndefined();
  fall('downpour');
  expect(note()).toBe('It pours now.');
  fall('sunshower');
  expect(note()).toBe('It rains in the sunshine now.');
  fall('overcast');
  expect(note()).toBe('It is a gray day.');
  // A rain that was picked says it by itself, but for one that waits for the sun.
  pick('Rain', 'In sunshine');
  expect(useLifeStore.getState().rain).toBe('sunshower');
  expect(note()).toBeUndefined();
  fall('drizzle');
  expect(note()).toBe('The sun is down, so it only drizzles.');
});

it('has a storm as the hardest rain, which brings its wind until another rain or wind is picked', async () => {
  await mount(DESKTOP);
  const chosen = (name: string) =>
    [...group(name)!.querySelectorAll('label')].find((l) => l.querySelector('input')!.checked)
      ?.textContent;
  const shows = () => [chosen('Wind'), chosen('Rain')];
  const choices = [...group('Rain')!.querySelectorAll('label')].map((l) => l.textContent);
  expect(choices.slice(-3)).toEqual(['Downpour', 'Storm', 'In sunshine']);
  expect([...group('Wind')!.querySelectorAll('label')].map((l) => l.textContent)).toEqual([
    ...['Live', 'Calm', 'Breeze', 'Gusty'],
  ]);

  pick('Wind', 'Calm');
  pick('Rain', 'Drizzle');
  pick('Rain', 'Storm');
  expect(useLifeStore.getState().wind).toBe('storm');
  expect(shows()).toEqual([undefined, 'Storm']);
  expect(described(group('Wind'))).toBe('Storm wind');
  expect(described(group('Rain'))).toBeUndefined();
  // Another rain ends it, and the wind is the one from before.
  pick('Rain', 'Steady');
  expect(shows()).toEqual(['Calm', 'Steady']);
  expect(described(group('Wind'))).toBeUndefined();
  // So does another wind, and the rain is the one from before.
  pick('Rain', 'Storm');
  pick('Wind', 'Gusty');
  expect(shows()).toEqual(['Gusty', 'Steady']);
  // A storm that was saved on an earlier visit has no wind from before it.
  act(() => useLifeStore.setState({ wind: 'storm', rain: 'live', beforeStorm: undefined }));
  expect(shows()).toEqual([undefined, 'Storm']);
  pick('Rain', 'None');
  expect(shows()).toEqual(['Live', 'None']);
  // Back to live leaves neither behind.
  pick('Rain', 'Storm');
  click('Back to live');
  expect(useLifeStore.getState()).toMatchObject({ wind: 'live', rain: 'live' });
});

describe('the river that the tide turns', () => {
  const river = { name: { en: 'Sample River' }, view: { lat: 3.5, lng: 4.5, zoom: 19 } };
  const tide = {
    ...{ lag: 7, river, source: 'Synthetic' },
    reach: { at: [4.5, 3.5] as [number, number], full: 1000, none: 2000 },
  };
  const rivers = { ...climate.rivers!, tide };
  const row = () => {
    lookFor('See the boats');
    return container.querySelector('[role=group][aria-label="Sample River"]')!;
  };

  it('tells what the tide does, flies to the boats, and turns it', async () => {
    await mount(DESKTOP, { rivers });
    // Its part of the map has not come yet.
    expect(described(row())).toBe('The tide comes this far up the river.');
    click('Turn the tide');
    expect(turnTide).not.toHaveBeenCalled();
    skyChanged({ tide: 'falling' });
    expect(described(row())).toBe('The tide is going out, and the river runs fast.');
    click('See the boats');
    expect(flyTo).toHaveBeenLastCalledWith(river.view);
    click('Turn the tide');
    expect(turnTide).toHaveBeenCalledOnce();
    expect(flyTo).toHaveBeenCalledTimes(2);
    skyChanged({ tide: 'turned' });
    expect(described(row())).toBe('The tide has turned the river round: it runs back up.');
    // Whoever is there already stays where they are.
    act(() => useAtlasStore.setState({ camera: { lat: 3.5, lng: 4.5, zoom: 19 } }));
    click('Turn the tide');
    expect(turnTide).toHaveBeenCalledTimes(2);
    expect(flyTo).toHaveBeenCalledTimes(2);
  });
  it('is left out for a city without one', async () => {
    await mount(DESKTOP);
    expect(row()).toBeNull();
  });
});

describe('the mountain', () => {
  const row = () => {
    lookFor('Go there');
    return container.querySelector('[role=group][aria-label="Mount Sample"]');
  };
  const FEW = 'Only a few clouds around the top. Most come at about 12:00.';
  /** The time in the city, eight hours ahead of Greenwich. */
  const cityTime = (hour: number, month = 6) =>
    vi.setSystemTime(Date.UTC(2026, month - 1, 15, hour - 8));
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] }));
  afterEach(() => void vi.useRealTimers());

  it('says what its clouds do at the hour shown, and follows the clock while that is live', async () => {
    cityTime(7);
    await mount(DESKTOP, { mountain });
    expect(row()!.textContent).toContain('Mount Sample');
    expect(described(row())).toBe(FEW);
    cityTime(10);
    act(() => void vi.advanceTimersByTime(60_000));
    expect(described(row())).toBe('Clouds are gathering on its slopes.');
    cityTime(23);
    act(() => void vi.advanceTimersByTime(60_000));
    expect(described(row())).toBe('The clouds are thinning out.');
    pick('Time', '15:00');
    expect(described(row())).toBe('In the clouds.');
    pick('Time', '08:00');
    expect(described(row())).toBe(FEW);
    // An event being played sets the time, and a storm closes the sky at any hour.
    act(() => useUiStore.setState({ procession: run() }));
    expect(described(row())).toBe('In the clouds.');
    act(() => useUiStore.setState({ procession: null }));
    pick('Rain', 'Storm');
    expect(described(row())).toBe('In the clouds.');
    // So does all rain but the one in sunshine.
    pick('Wind', 'Live');
    for (const falls of ['steady', undefined, 'drizzle', 'sunshower'] as const) {
      skyChanged({ falls });
      expect(described(row())).toBe(falls && falls !== 'sunshower' ? 'In the clouds.' : FEW);
    }
  });

  it('says that they pour over its ridge while the wind drives them there', async () => {
    cityTime(7);
    const pours = { over: 900, hours: [[7, 1], [12, 0], [20, 0]] as [number, number][], months: Array<number>(12).fill(1), source: 'Synthetic' }; // prettier-ignore
    await mount(DESKTOP, { mountain: { ...mountain, pours } });
    pick('Wind', 'Breeze');
    expect(described(row())).toBe('Clouds pour over its ridge.');
    pick('Wind', 'Calm');
    expect(described(row())).toBe(FEW);
    pick('Wind', 'Breeze');
    pick('Time', '15:00');
    expect(described(row())).toBe('In the clouds.');
  });

  it('keeps to the month it is, whatever month the trees and the rivers show', async () => {
    cityTime(15);
    await mount(DESKTOP, { mountain });
    pick('Month', 'Jan');
    expect(described(row())).toBe('In the clouds.');
    cityTime(15, 1);
    act(() => void vi.advanceTimersByTime(60_000));
    expect(described(row())).toBe('Only a few clouds around the top.');
  });

  it('is one click away, also from phones, whose menu makes way for it', async () => {
    await mount(DESKTOP, { mountain });
    click('Go there');
    expect(flyTo).toHaveBeenCalledExactlyOnceWith({ lat: 1.5, lng: 2.5, zoom: 15 });
    expect(shown()).toBe(true);
    await mount(PHONE, { mountain });
    click('Menu');
    click('Go there');
    expect(flyTo).toHaveBeenCalledTimes(2);
    expect(shown()).toBe(false);
  });

  describe('with rain on its slopes', () => {
    const river = { name: { en: 'Sample River' }, view: { lat: 3.5, lng: 4.5, zoom: 17 } };
    const wet = { mountain: { ...mountain, rain: { river, source: 'Synthetic' } } };
    const RISING = 'The Sample River is rising in the city.';
    const status = () => container.querySelector('p[role=status]')?.textContent;

    it('has it rain, tells how it goes on, and from then on shows the river', async () => {
      cityTime(12);
      await mount(DESKTOP, wet);
      expect(described(row())).toBe('In the clouds.');
      focus(button('Let it rain'));
      click('Let it rain');
      expect(rainOnMountain).toHaveBeenCalledOnce();
      expect(flyTo).toHaveBeenLastCalledWith({ lat: 1.5, lng: 2.5, zoom: 15 });

      skyChanged({ rain: 'darkening' });
      expect(described(row())).toBe('The clouds are getting dark.');
      expect(button('Let it rain').title).toBe('It is about to rain there.');
      click('Let it rain');
      expect(rainOnMountain).toHaveBeenCalledOnce();
      expect(flyTo).toHaveBeenCalledOnce();
      // One button that is always the next thing to do, so whoever is at it stays there.
      const next = button('Let it rain');
      for (const [rain, note] of [
        ['raining', 'It rains on the slopes. The river in the city rises in a minute.'],
        ['rising', RISING],
        ['high', 'The Sample River stands high, brown with mud.'],
        ['sinking', 'The Sample River is going down again.'],
      ] as const) {
        skyChanged({ rain });
        expect(described(row())).toBe(note);
        expect(button('See the river')).toBe(next);
        expect(document.activeElement).toBe(next);
        click('See the river');
        expect(flyTo).toHaveBeenLastCalledWith(river.view);
      }
      expect(flyTo).toHaveBeenCalledTimes(5);
      skyChanged({ rain: null });
      expect(described(row())).toBe('In the clouds.');
      click('Let it rain');
      expect(rainOnMountain).toHaveBeenCalledTimes(2);
    });

    it('says why it cannot rain: in a storm, with reduced motion and before its clouds come', async () => {
      await mount(DESKTOP, wet);
      pick('Rain', 'Storm');
      const rains = () => {
        click('Let it rain');
        return button('Let it rain').ariaDisabled === 'false';
      };
      expect(rains()).toBe(false);
      expect(button('Let it rain').title).toBe('The storm brings rain by itself.');
      pick('Wind', 'Live');
      mediaChanged({ reduced: true });
      expect(rains()).toBe(false);
      const STILL = 'No rain while your system asks for reduced motion.';
      expect(button('Let it rain').title).toBe(STILL);
      expect(described(row())).toContain(STILL);
      mediaChanged({ reduced: false });
      const { schedule } = eventFixtures[0]!;
      const [title, route] = [{ en: 'Boats' }, [[0, 0], [1, 0]] as [number, number][]]; // prettier-ignore
      const onRiver = { id: 'boats', kind: 'fluvial', status: 'draft', title, route, length_m: 100, schedule } as const; // prettier-ignore
      const boats = { ...run(), id: 'boats' };
      act(() => useUiStore.setState({ processions: [onRiver], procession: boats }));
      expect(rains()).toBe(false);
      expect(described(row())).toContain('No rain while the procession is on the river.');
      act(() => useUiStore.setState({ procession: null }));
      skyChanged({ clouds: false });
      expect(rains()).toBe(false);
      expect(button('Let it rain').title).toBe('Its clouds have not loaded.');
      expect(rainOnMountain).not.toHaveBeenCalled();
      skyChanged({ clouds: true });
      expect(rains()).toBe(true);
    });

    it('tells whoever has the menu closed that the river rises, as on phones', async () => {
      await mount(PHONE, wet);
      click('Menu');
      click('Let it rain');
      expect(shown()).toBe(false);
      skyChanged({ rain: 'raining' });
      expect(status()).toBeUndefined();
      skyChanged({ rain: 'rising' });
      expect(status()).toBe(RISING);
      focus(button('See the river'));
      click('See the river');
      expect(flyTo).toHaveBeenLastCalledWith(river.view);
      // It goes once the river is in sight, and comes back away from it.
      const look = (camera: CameraState) => act(() => useAtlasStore.getState().initCamera(camera));
      look({ ...river.view, lat: river.view.lat + 0.0005 });
      expect(status()).toBeUndefined();
      look({ ...river.view, zoom: 14 });
      expect(status()).toBe(RISING);
      look({ ...river.view, lat: river.view.lat + 0.01 });
      expect(status()).toBe(RISING);
      // The open menu says it itself.
      click('Menu');
      expect(status()).toBeUndefined();
      expect(described(row())).toBe(RISING);
      click('See the river');
      expect(shown()).toBe(false);
      focus(button('See the river'));
      skyChanged({ rain: 'high' });
      expect(status()).toBeUndefined();
      expect(document.activeElement).toBe(map);
    });

    it('shows where the brown river runs into a clear one, while it is brown', async () => {
      const meets = { name: { en: 'Clear River' }, view: { lat: 3, lng: 4, zoom: 17 } };
      const rain = { ...wet.mountain.rain, meets };
      await mount(DESKTOP, { mountain: { ...mountain, rain } });
      for (const now of [null, 'raining'] as const) {
        skyChanged({ rain: now });
        expect(has('See the rivers mix')).toBe(false);
      }
      for (const now of ['rising', 'high', 'sinking'] as const) {
        skyChanged({ rain: now });
        click('See the rivers mix');
        expect(flyTo).toHaveBeenLastCalledWith(meets.view);
      }
    });

    it('is left out for a mountain without it', async () => {
      await mount(DESKTOP, { mountain });
      expect(has('Go there')).toBe(true);
      expect(has('Let it rain')).toBe(false);
    });
  });

  it('shows its falls, by name if there is more than one', async () => {
    const fall = (name: string, lat: number): MountainFall => ({
      name: { en: name },
      lip: [2.5, lat],
      pool: [2.5, lat],
      out: [2.5, lat],
      half: [5, 5],
      view: { lat, lng: 2.5, zoom: 20 },
      source: 'Synthetic',
    });
    const [one, two] = [fall('Upper Falls', 1.4), fall('Lower Falls', 1.3)];
    await mount(PHONE, { mountain: { ...mountain, falls: [one] } });
    click('Menu');
    click('See the falls');
    expect(flyTo).toHaveBeenLastCalledWith(one.view);
    expect(shown()).toBe(false);
    await mount(DESKTOP, { mountain: { ...mountain, falls: [one, two] } });
    expect(has('See Upper Falls')).toBe(true);
    click('See Lower Falls');
    expect(flyTo).toHaveBeenLastCalledWith(two.view);
  });

  it('has no line in a city without one, nor in the years before the map', async () => {
    await mount(DESKTOP);
    expect(has('Go there')).toBe(false);
    await mount(DESKTOP, { mountain });
    expect(has('Go there')).toBe(true);
    act(() => {
      timelineControls.configure('test', true);
      useTimelineStore.setState({ history: historyFixture, status: 'ready' });
    });
    act(() => timelineControls.toStop(1));
    expect(has('Go there')).toBe(false);
  });
});

it('asks for the coordinates, and copies a link to the view on screen', async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const before = window.location.href;
  try {
    // The address bar is still where the view was.
    window.history.replaceState(null, '', '/test?lat=1&lng=1&z=15');
    await mount(DESKTOP);
    click('Coordinates');
    expect(useMenuStore.getState().coordinates).toBe(true);
    expect(button('Coordinates').ariaPressed).toBe('true');

    act(() => useAtlasStore.getState().setCamera({ lat: 13.62, lng: 123.19, zoom: 17.5 }));
    const copy = button('Copy link to this view');
    await act(async () => {
      copy.click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/test?lat=13.62&lng=123.19&z=17.5`,
    );
    expect(copy.querySelector('[role=status]')?.textContent).toBe('Link to this view copied');
    writeText.mockRejectedValue(new Error('denied'));
    await act(async () => {
      copy.click();
      await Promise.resolve();
    });
    expect(copy.textContent).toBe('Copy failed');
  } finally {
    window.history.replaceState(null, '', before);
    Reflect.deleteProperty(navigator, 'clipboard');
  }
});

it('lists the events in order, keeps the caption across seasons and restores the clock', async () => {
  const legacy = {
    ...eventFixtures[3]!,
    id: 'legacy',
    season: undefined,
    label: undefined,
    title: { en: 'Legacy river' },
  };
  useLifeStore.setState({ time: 'night', season: 'feast' });
  useUiStore.setState({ processions: [legacy, ...[...eventFixtures].reverse()] });
  await mount(DESKTOP);
  const events = () => {
    lookFor('▶');
    return names().filter((name) => name.startsWith('▶'));
  };
  const caption = () => container.querySelector('p[role=status]')?.textContent;
  const clock = () =>
    [...container.querySelectorAll('span')].find((s) => s.textContent.endsWith('· event'))
      ?.textContent;
  const inSeason = eventFixtures.map((event) => `▶ ${event.label!.en}`);
  expect(events()).toEqual([...inSeason, '▶ Legacy river']);
  expect(caption()).toBeUndefined();

  act(() => useUiStore.setState({ procession: run() }));
  expect(caption()).toBe(
    'Illustrative event (simulated) · draft: route and schedule not yet verified',
  );
  expect(clock()).toBe('12:00 · event');
  expect(radio('Time', '12:00').disabled).toBe(true);
  for (const element of [group('Time')!, radio('Time', 'Live')])
    expect(element.getAttribute('title')).toBe(
      'The event sets the time and the month while it plays.',
    );
  // Its clock is the chosen one, after Live, and moves none of the others.
  const times = () => [...group('Time')!.querySelectorAll('label')].map((l) => l.textContent);
  const others = [
    '02:00',
    '06:00',
    'Sunrise',
    '08:00',
    '12:00',
    '15:00',
    'Sunset',
    '18:00',
    '22:00',
  ];
  expect(times()).toEqual(['Live', '12:00', ...others]);
  expect(group('Time')!.querySelectorAll('label')[1]!.querySelector('input')!.checked).toBe(true);
  // Below the part on show, whichever it is, so nothing moves away from the pointer.
  for (const place of ['▶', 'Life', 'Quality', 'Brownout']) {
    lookFor(place);
    const part = container.querySelector('[role=tabpanel]')!;
    expect(part.nextElementSibling!.contains(button('Stop'))).toBe(true);
  }
  act(() => useUiStore.setState({ procession: run(0.25) }));
  expect(clock()).toBe('13:00 · event');
  expect(times()).toEqual(['Live', '13:00', ...others]);
  // It brings its own season, whatever is picked.
  act(() => useLifeStore.setState({ season: 'winter' }));
  expect(events()).toEqual([...inSeason, '▶ Legacy river']);
  expect(radio('Season', 'Feast').checked).toBe(true);
  expect(caption()).toContain('(simulated)');
  // The menu closed: the event is what the map shows, not the time it was left at.
  click('Menu');
  expect(caption()).toContain('(simulated)');
  expect(names()).not.toContain('Back to live');
  click('Menu');

  focus(button('Stop'));
  click('Stop');
  expect(stopProcession).toHaveBeenCalledOnce();
  expect(caption()).toBeUndefined();
  expect(document.activeElement).toBe(map);
  for (const id of ['cathedral', 'basilica']) {
    act(() => useUiStore.setState({ procession: run(0, id) }));
    expect(caption()).toContain('draft: gathering and schedule not yet verified');
  }
  act(() => useUiStore.setState({ procession: { ...run(), live: true } }));
  expect(caption()).toContain('happening now');
  expect(names()).not.toContain('Stop');
  act(() => useUiStore.setState({ procession: null }));
  expect(radio('Time', '22:00').disabled).toBe(false);
  expect(radio('Time', '22:00').checked).toBe(true);
  expect(useLifeStore.getState().time).toBe('night');
});

it('opens the timeline, and leaves modern things out of the years before the map', async () => {
  useLifeStore.setState({ season: 'feast' });
  useUiStore.setState({ processions: [{ ...eventFixtures[0]!, season: undefined }] });
  await mount(DESKTOP);
  const modern = ['▶ Illustrative event', 'Speech', 'Emoji', 'Brownout', 'House fire'];
  const note = 'Seasons, events, speech, emoji and brownouts belong to the city today.';
  const present = () => {
    expect(modern.filter((name) => !has(name))).toEqual([]);
    expect(radio('Season', 'Feast').checked).toBe(true);
    expect(container.textContent).not.toContain(note);
  };
  present();
  expect(names()).not.toContain('Timeline');
  act(() => {
    timelineControls.configure('test', true);
    useTimelineStore.setState({ history: historyFixture, status: 'ready' });
  });
  click('Timeline');
  expect(useAtlasStore.getState().timelineOpen).toBe(true);
  expect(button('Timeline').ariaExpanded).toBe('true');
  present();

  act(() => timelineControls.toStop(1));
  for (const label of modern) expect(has(label)).toBe(false);
  expect(group('Speech translation')).toBeNull();
  // What there is to explore is all of today, so the menu falls back to its first part.
  act(() => useMenuStore.setState({ tab: 'explore' }));
  expect(container.querySelector('[role=tab][aria-selected=true]')!.textContent).toBe('Time & sky');
  expect(group('Season')).toBeNull();
  expect(container.textContent).toContain(note);
  expect([has('Life'), has('Sound')]).toEqual([true, true]);
  // Nor does the season count as something to take back. Trees and rivers had their months then too.
  click('Menu');
  expect(names()).not.toContain('Back to live');
  click('Menu');
  pick('Month', 'Apr');
  click('Menu');
  expect(names()).toContain('Back to live');
  click('Back to live');
  click('Menu');

  // Back at today it stays at the part that was on show, whose controls may have the focus.
  act(() => useMenuStore.setState({ tab: 'explore' }));
  act(() => timelineControls.toStop(3));
  expect(container.querySelector('[role=tab][aria-selected=true]')!.textContent).toBe('Time & sky');
  present();
});

it('shows one part at a time, by mouse or by keyboard', async () => {
  await mount(DESKTOP);
  const tabs = () => [...container.querySelectorAll<HTMLElement>('[role=tab]')];
  const chosen = () => tabs().find((tab) => tab.ariaSelected === 'true')!.textContent;
  expect(chosen()).toBe('Time & sky');
  act(() => tabs()[3]!.click());
  expect(chosen()).toBe('Map');
  // The menu comes back as it was left.
  click('Menu');
  click('Menu');
  expect(chosen()).toBe('Map');
  focus(tabs()[3]!);
  press('ArrowRight');
  expect([chosen(), document.activeElement]).toEqual(['Time & sky', tabs()[0]]);
  press('End');
  expect(document.activeElement).toBe(tabs()[3]);
  press('ArrowLeft');
  expect(chosen()).toBe('Explore');
});

it('takes back at once what is not live, from its first part too', async () => {
  await mount(DESKTOP);
  expect(names()).not.toContain('Back to live');
  pick('Time', '22:00');
  pick('Rain', 'Downpour');
  focus(button('Back to live'));
  click('Back to live');
  expect(useLifeStore.getState()).toMatchObject({ time: 'live', rain: 'live' });
  expect(names()).not.toContain('Back to live');
  expect(document.activeElement).toBe(container.querySelector('[role=tab]'));
});
