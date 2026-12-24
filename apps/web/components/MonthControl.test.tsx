import type { ClimateConfig } from '@atlas/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLifeStore } from '@/state/life';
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
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'] });
  // December 1 in Manila, still November 30 in Greenwich.
  vi.setSystemTime('2026-11-30T17:00:00Z');
  useLifeStore.setState({ month: undefined, time: 'night', wind: 'calm', season: 'winter' });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useLifeStore.setState({ month: undefined, time: 'live', wind: 'live', season: 'auto' });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const render = (pack: ClimateConfig | undefined) =>
  act(() => root.render(<MonthControl climate={pack} timezone="Asia/Manila" />));
const radios = () => [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
const shown = (radio: HTMLInputElement) => radio.closest('label')!.textContent;
const chosen = () => radios().filter((radio) => radio.checked);
const note = () => {
  const group = container.querySelector('[role="radiogroup"]')!;
  return document.getElementById(group.getAttribute('aria-describedby') ?? '')?.textContent;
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
  expect(note()).toBe('Pick a month to see its grass and rivers. Nothing else changes.');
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
  }
});
