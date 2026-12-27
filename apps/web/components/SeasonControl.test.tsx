import type { Atlas } from '@atlas/renderer';
import { epochDay, type ProcessionRoute, type SeasonConfig } from '@atlas/shared';
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { useLifeStore } from '@/state/life';
import { SeasonControl, SeasonEvents } from './SeasonControl';
import { useUiStore } from '@/state/ui';
import { eventFixtures } from './procession-fixtures.test-utils';
const season = (id: string, en: string, month: number): SeasonConfig => ({
  id,
  title: { en },
  window: { from: { month, day: 1 }, to: { month, day: 30 } },
  sources: [{ title: 'Calendar', url: 'https://example.com/calendar' }],
  lanterns: { label: 'Stars', shape: 'star' },
});
const seasons = [season('winter', 'Winter', 12), season('feast', 'Feast', 9)];
const IN_WINTER = '2026-12-15T04:00:00Z',
  IN_FEAST = '2026-09-10T04:00:00Z';
let container: HTMLDivElement, root: Root, reduced: boolean;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(IN_WINTER);
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({
    matches: reduced,
    addEventListener() {},
    removeEventListener() {},
  }));
  useUiStore.setState({ processions: [], procession: null });
  useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 18 } });
  useLifeStore.setState({
    ...{ season: 'auto', enabled: false, time: 'night', wind: 'calm' },
    ...{ month: undefined, fromSeason: undefined },
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasInstance.setState({ atlas: null });
  useAtlasStore.setState({ camera: null });
  useUiStore.setState({ processions: [] });
  useLifeStore.setState({ season: 'auto' });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const radios = () => [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
const option = (radio: HTMLInputElement) => radio.closest('label')!;
const options = () => radios().map((radio) => option(radio).textContent);
const chosen = () =>
  radios()
    .filter((radio) => radio.checked)
    .map((radio) => option(radio).textContent);
const choose = (label: string) =>
  act(() =>
    radios()
      .find((radio) => option(radio).textContent === label)!
      .click(),
  );
it('shows the five events in occurrence order for picked and Today seasons, then those of no season, and plays only when available', () => {
  const play = vi.fn(() => true),
    fly = vi.fn();
  useAtlasInstance.setState({
    atlas: {
      playProcession: play,
      flyTo: fly,
      getCamera: () => ({ zoom: 18 }),
    } as unknown as Atlas,
  });
  const market: ProcessionRoute = {
    ...eventFixtures[0]!,
    id: 'market',
    title: { en: 'Market day' },
    label: undefined,
    season: undefined,
  };
  useUiStore.setState({ processions: [...eventFixtures, market].reverse() });
  act(() => {
    useLifeStore.setState({ season: 'feast', enabled: true });
    root.render(
      createElement(
        Fragment,
        null,
        createElement(SeasonControl, { seasons }),
        createElement(SeasonEvents, { seasons }),
      ),
    );
  });
  const events = () => container.querySelector('[role="group"][aria-label="Events"]')!;
  const buttons = () => [...events().querySelectorAll('button')];
  const all = [...eventFixtures.map((p) => `▶ ${p.label!.en}`), '▶ Market day'];
  expect(buttons().map((b) => b.textContent)).toEqual(all);
  act(() => buttons()[0]!.click());
  expect(play).toHaveBeenLastCalledWith('street');
  expect(fly).toHaveBeenLastCalledWith({ lng: 1, lat: 2, zoom: 18 });
  act(() => buttons()[1]!.click());
  expect(fly).toHaveBeenLastCalledWith({ lng: 1.0001, lat: 2.0001, zoom: 18 });
  play.mockReturnValue(false);
  fly.mockClear();
  act(() => buttons()[0]!.click());
  expect(fly).not.toHaveBeenCalled();
  expect(events().querySelector('p')).toBeNull();
  expect(events().hasAttribute('aria-describedby')).toBe(false);
  act(() => useLifeStore.setState({ enabled: false }));
  expect(buttons().every((b) => b.disabled)).toBe(true);
  expect(events().querySelector('p')!.textContent).toBe('Turn Life on to play one.');
  expect(events().getAttribute('aria-describedby')).toBe(events().querySelector('p')!.id);
  reduced = true;
  act(() => useLifeStore.setState({ enabled: true }));
  expect(buttons().every((b) => b.disabled)).toBe(true);
  expect(events().querySelector('p')!.textContent).toContain('reduced motion');
  reduced = false;
  choose('Winter');
  expect(buttons().map((b) => b.textContent)).toEqual(['▶ Market day']);
  vi.setSystemTime(IN_FEAST);
  choose('Today · Winter');
  expect(options()[0]).toBe('Today · Feast');
  expect(buttons().map((b) => b.textContent)).toEqual(all);
});
it('offers Today and each pack title in one click, keeps the season of today on show, and preserves other preferences', () => {
  act(() => root.render(createElement(SeasonControl, { seasons })));
  expect(container.querySelector('[role="radiogroup"]')!.getAttribute('aria-label')).toBe('Season');
  expect(options()).toEqual(['Today · Winter', 'Winter', 'Feast']);
  expect(chosen()).toEqual(['Today · Winter']);
  expect(radios()[2]!.title).toBe('Preview seasonal decorations');
  choose('Feast');
  expect(useLifeStore.getState().season).toBe('feast');
  expect(chosen()).toEqual(['Feast']);
  expect(options()[0]).toBe('Today · Winter');
  choose('Winter');
  expect(useLifeStore.getState().season).toBe('winter');
  expect(chosen()).toEqual(['Winter']);
  choose('Today · Winter');
  expect(useLifeStore.getState()).toMatchObject({
    season: 'auto',
    enabled: false,
    time: 'night',
    wind: 'calm',
  });
});
it('sets the time and the month of a season that has a moment, and puts them back with Today', () => {
  const seasons = [
    { ...season('winter', 'Winter', 12), moment: { day: -6, at: 1430 } },
    { ...season('feast', 'Feast', 9), moment: { day: -10, at: 1080 } },
    season('plain', 'Plain', 5),
  ];
  const set = () => {
    const { season, time, month } = useLifeStore.getState();
    return [season, time, month];
  };
  const note = () => container.querySelector('p')?.textContent;
  const changes = vi.fn();
  const off = useLifeStore.subscribe(changes);
  act(() => root.render(createElement(SeasonControl, { seasons })));
  expect(note()).toBeUndefined();
  choose('Winter');
  expect(set()).toEqual(['winter', 1430, 12]);
  expect(note()).toBe('On December 24. Sets the time and month.');
  // One of the menu's own hours, and still what there was before the first.
  choose('Feast');
  expect(set()).toEqual(['feast', 'dusk', 9]);
  expect(note()).toBe('On September 20. Sets the time and month.');
  choose('Today · Winter');
  expect(set()).toEqual(['auto', 'night', undefined]);
  // Each of them in one go: everybody on the map starts over with it.
  expect(changes).toHaveBeenCalledTimes(3);
  off();
  // What was set by hand since stays, and one without a moment changes nothing else.
  choose('Winter');
  act(() => useLifeStore.setState({ time: 'noon' }));
  choose('Plain');
  expect(set()).toEqual(['plain', 'noon', undefined]);
  expect(note()).toBeUndefined();
});
it('chooses the season of the picked month by itself, and none where it has none', () => {
  act(() => root.render(createElement(SeasonControl, { seasons })));
  const month = (month: number | undefined) => act(() => useLifeStore.setState({ month }));
  month(9);
  expect(chosen()).toEqual(['Feast']);
  expect(container.querySelector('p')).toBeNull();
  month(4);
  expect(chosen()).toEqual([]);
  // Today is today’s month again.
  choose('Today · Winter');
  expect(chosen()).toEqual(['Today · Winter']);
  expect(useLifeStore.getState()).toMatchObject({ season: 'auto', month: undefined });
});
it('says nothing of another day while an event of today goes on', () => {
  const winter = { ...season('winter', 'Winter', 12), moment: { day: -6, at: 1430 } };
  act(() => root.render(createElement(SeasonControl, { seasons: [winter] })));
  choose('Winter');
  expect(container.querySelector('p')).not.toBeNull();
  act(() => useUiStore.setState({ procession: { id: 'boats', live: true, progress: 0.5 } }));
  expect(container.querySelector('p')).toBeNull();
});
it('shows the season of the event that plays again, and ends that for another', () => {
  const stopProcession = vi.fn();
  useAtlasInstance.setState({ atlas: { stopProcession } as unknown as Atlas });
  const time = { day: epochDay(2026, 9, 11), instantMs: 0, minute: 720, date: '', time: '12:00' };
  const procession = { id: eventFixtures[0]!.id, live: false, progress: 0, time };
  act(() => {
    useUiStore.setState({ processions: eventFixtures, procession });
    root.render(createElement(SeasonControl, { seasons }));
  });
  expect(chosen()).toEqual(['Feast']);
  expect(container.querySelector('p')!.textContent).toContain('On September 11.');
  expect(useLifeStore.getState()).toMatchObject({ season: 'auto', time: 'night' });
  // Today has been the choice all along, so the map hears of no other.
  choose('Today · Winter');
  expect(stopProcession).toHaveBeenCalledOnce();
  act(() => useUiStore.setState({ procession: null }));
  expect(chosen()).toEqual(['Today · Winter']);
});
it('reads today from the calendar in the city, and names no season outside them all', () => {
  // Still November 30 in Greenwich.
  vi.setSystemTime('2026-11-30T17:00:00Z');
  const render = (timezone?: string) =>
    act(() => root.render(createElement(SeasonControl, { seasons, timezone })));
  render();
  expect(options()[0]).toBe('Today');
  render('Asia/Manila');
  expect(options()[0]).toBe('Today · Winter');
  render();
  act(() => useAtlasStore.setState({ camera: { lng: 123, lat: 0, zoom: 18 } }));
  expect(options()[0]).toBe('Today · Winter');
});
it('hides for a pack with no seasons and counts an obsolete choice as Today', () => {
  act(() => root.render(createElement(SeasonControl, {})));
  expect(container.innerHTML).toBe('');
  act(() => root.render(createElement(SeasonEvents, {})));
  expect(container.innerHTML).toBe('');
  act(() => {
    useLifeStore.setState({ season: 'obsolete' });
    root.render(createElement(SeasonControl, { seasons }));
  });
  expect(chosen()).toEqual(['Today · Winter']);
  choose('Winter');
  expect(useLifeStore.getState().season).toBe('winter');
});
