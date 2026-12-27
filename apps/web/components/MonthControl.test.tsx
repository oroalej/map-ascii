import type { ProcessionRun } from '@atlas/renderer';
import { epochDay, type ClimateConfig, type RuntimeStreetWorks } from '@atlas/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLifeStore } from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { useAtlasStore } from '@/state/store';
import { useTimelineStore } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { historyFixture } from './history-fixtures.test-utils';
import { MonthControl, MONTHS } from './MonthControl';

const base: ClimateConfig = {
  wind: [],
  default: { from: 90, strength: 'breeze' },
  source: 'Synthetic',
};
const climate: ClimateConfig = {
  ...base,
  grass: { dry: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], source: 'Synthetic' },
  rivers: { level: [0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 1], source: 'Synthetic' },
};
const hours = { from: 7, to: 17 };
const works = {
  collection: { hours },
  repairs: { hours, share: 0.4 },
  construction: { hours, share: 0.25 },
} satisfies RuntimeStreetWorks;
const { collection, repairs, construction } = works;
const PRESENT = useAtlasStore.getState().year;
let container: HTMLDivElement, root: Root;
let reduced: boolean;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({
    ...{ addEventListener() {}, removeEventListener() {} },
    matches: reduced,
  }));
  vi.useFakeTimers({ toFake: ['Date'] });
  // December 1 in Manila, still November 30 in Greenwich.
  vi.setSystemTime('2026-11-30T17:00:00Z');
  useLifeStore.setState({ month: undefined, time: 'night', wind: 'calm', season: 'winter' });
  useMenuStore.setState({ row: 'Month' });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useLifeStore.setState({ enabled: true, month: undefined, time: 'live', wind: 'live', season: 'auto' }); // prettier-ignore
  useTimelineStore.setState({ history: null });
  useAtlasStore.setState({ year: PRESENT });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const render = (pack: ClimateConfig | undefined, streetWorks?: RuntimeStreetWorks) =>
  act(() =>
    root.render(<MonthControl climate={pack} streetWorks={streetWorks} timezone="Asia/Manila" />),
  );
const pick = (month: number) => act(() => radios()[month]!.click());
const radios = () => [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
const shown = (radio: HTMLInputElement) => radio.closest('label')!.textContent;
const chosen = () => radios().filter((radio) => radio.checked);
const note = () => {
  const group = container.querySelector('[role="radiogroup"]')!;
  return document.getElementById(group.getAttribute('aria-describedby') ?? '')?.textContent;
};
/** What the row says to whoever points at it, instead of a line that is always there. */
const hint = () => {
  expect(note()).toBeUndefined();
  return container.querySelector<HTMLElement>('[role="radiogroup"]')!.title;
};

it('offers today and the twelve months, by their full names to a screen reader', () => {
  render(climate);
  expect(container.querySelector('[role="radiogroup"]')!.getAttribute('aria-label')).toBe('Month');
  expect(radios().map(shown)).toEqual(['Today', ...MONTHS.map((name) => name.slice(0, 3))]);
  expect(radios().map((radio) => radio.ariaLabel)).toEqual([null, ...MONTHS]);
  expect(MONTHS).toHaveLength(12);
  expect(chosen().map(shown)).toEqual(['Today']);
});

it('says what a month changes, then what the chosen one is like, and touches nothing else', () => {
  render(climate);
  expect(hint()).toBe('Pick a month to see its grass and rivers. Nothing else changes.');
  // Today is in December, by the city's clock.
  expect(radios()[0]!.title).toBe('Rivers full.');
  expect(radios()[4]!.title).toBe('Rivers low.');
  act(() => radios()[4]!.click());
  expect(useLifeStore.getState()).toMatchObject({
    month: 4,
    time: 'night',
    wind: 'calm',
    season: 'winter',
  });
  expect(chosen().map(shown)).toEqual(['Apr']);
  expect(note()).toBe('Rivers low.');
  // Nothing is known of August.
  act(() => radios()[8]!.click());
  expect(useLifeStore.getState().month).toBe(8);
  expect(note()).toBeUndefined();
  act(() => radios()[0]!.click());
  expect(useLifeStore.getState().month).toBeUndefined();
});

it('is left out for a pack with no year', () => {
  for (const pack of [undefined, base, { ...base, trees: { mix: {}, source: 'Synthetic' } }]) {
    render(pack);
    expect(container.innerHTML).toBe('');
    // Its garbage is of today whatever the month.
    render(pack, { collection });
    expect(container.innerHTML).toBe('');
  }
});

it('says that a month moves on what the city builds and repairs, whichever the pack has', () => {
  render(climate, works);
  expect(hint()).toBe(
    'Pick a month to see its grass and rivers, and how far building sites and road repairs are by then.',
  );
  pick(4);
  expect(note()).toBe('Rivers low. Building sites and road repairs as far as they are by April.');
  // Nothing is known of what grows in August.
  pick(8);
  expect(note()).toBe('Building sites and road repairs as far as they are by August.');
  // December has begun: they are where they are today.
  pick(12);
  expect(note()).toBe('Rivers full.');
  render(climate, { repairs });
  pick(1);
  expect(note()).toBe('Road repairs as far as they are by January.');

  // A pack that has only them has the choice as well.
  render(base, { collection, construction });
  expect(note()).toBe('Building sites as far as they are by January.');
  pick(12);
  expect(note()).toBeUndefined();
  pick(0);
  expect(hint()).toBe('Pick a month to see how far building sites are by then.');
});

it('says nothing of them while nobody is about, as nobody builds or repairs then', () => {
  const plain = 'Pick a month to see its grass and rivers. Nothing else changes.';
  useLifeStore.setState({ enabled: false });
  render(climate, works);
  expect(hint()).toBe(plain);
  pick(4);
  expect(note()).toBe('Rivers low.');
  pick(0);
  act(() => useLifeStore.setState({ enabled: true }));
  expect(hint()).toContain('building sites');
  reduced = true;
  render(climate, works);
  expect(hint()).toBe(plain);
  // Nothing would change at all.
  render(base, works);
  expect(container.innerHTML).toBe('');
});

it('says nothing of them in any year but today’s, which has none', () => {
  useTimelineStore.setState({ history: historyFixture });
  // The last few years have today's streets, and no work on them all the same.
  for (const year of [1845, 2017]) {
    useAtlasStore.setState({ year });
    render(climate, works);
    expect(hint()).toBe('Pick a month to see its grass and rivers. Nothing else changes.');
    pick(4);
    expect(note()).toBe('Rivers low.');
    pick(0);
    render(base, works);
    expect(container.innerHTML).toBe('');
  }
  act(() => useAtlasStore.setState({ year: PRESENT }));
  pick(4);
  expect(note()).toBe('Building sites and road repairs as far as they are by April.');
  // An event that is played again has the month, and they are of its day.
  const time = { day: epochDay(2026, 9, 11) };
  const procession = { id: 'street', live: false, progress: 0, time } as ProcessionRun;
  act(() => useUiStore.setState({ procession }));
  expect(chosen().map(shown)).toEqual(['Sep']);
  expect(radios().every((radio) => radio.disabled)).toBe(true);
  expect(note()).toBe('Building sites and road repairs as far as they are by September.');
  act(() => useUiStore.setState({ procession: null }));
  expect(chosen().map(shown)).toEqual(['Apr']);
});
