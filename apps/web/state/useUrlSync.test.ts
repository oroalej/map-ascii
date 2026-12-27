import type { Atlas } from '@atlas/renderer';
import type { Tour } from '@atlas/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from './store';
import { setTourRunner, tourControls, useTourStore } from './tour';
import { useLifeStore } from './life';
import { attachUrlSync } from './useUrlSync';
import { selectPlace } from './selection';
import { useTiltStore } from './tilt';
import { useUiStore } from './ui';

let detach: (() => void) | undefined;
const camera = { lat: 1, lng: 2, zoom: 15 };
const tour: Tour = {
  id: 'tour/example',
  title: { en: 'Example' },
  status: 'draft',
  steps: [0, 1].map((i) => ({ camera, duration_ms: 1000, narration: { en: String(i) } })),
};
const atlas = { setCamera: vi.fn(), setHighlighted: vi.fn() };
const runner = { show: vi.fn(), hold: vi.fn(), cancelHold: vi.fn(), stop: vi.fn() };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/example?lat=1&lng=2&z=15');
  useAtlasStore.setState({ ...initialAtlasState(), camera });
  useAtlasInstance.setState({ atlas: atlas as unknown as Atlas });
  useTourStore.setState({
    dataStatus: 'ready',
    pending: null,
    tours: [tour],
    active: null,
    menuOpen: false,
  });
  setTourRunner(runner);
  detach = attachUrlSync();
});
afterEach(() => {
  detach?.();
  useAtlasInstance.setState({ atlas: null });
  useLifeStore.setState({ month: undefined, fromSeason: undefined });
  useTiltStore.setState({ choice: 0 });
  setTourRunner(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function history(search: string) {
  window.history.replaceState(null, '', `/example?${search}`);
  const push = vi.spyOn(window.history, 'pushState');
  const replace = vi.spyOn(window.history, 'replaceState');
  window.dispatchEvent(new PopStateEvent('popstate'));
  return { push, replace };
}

it('same-ID history clears a map anchor and restores only the encoded camera', () => {
  selectPlace('osm:way/1', { origin: 'pointer', anchor: [7, 8] });
  history('lat=3&lng=4&z=17&sel=osm:way/1');
  expect(useUiStore.getState()).toMatchObject({
    anchor: null,
    picked: null,
    selection: { origin: 'programmatic' },
  });
  expect(atlas.setCamera).toHaveBeenLastCalledWith({ lat: 3, lng: 4, zoom: 17 });
});

it('restores year and selection, cancels a pending write, and does not rewrite history', () => {
  useAtlasStore.getState().setCamera({ zoom: 16 });
  const { push, replace } = history('lat=3&lng=4&z=17&year=1990&sel=osm:way/1');
  expect(useAtlasStore.getState()).toMatchObject({ year: 1990, selectedId: 'osm:way/1' });
  expect(atlas.setCamera).toHaveBeenCalledWith({ lat: 3, lng: 4, zoom: 17 });
  expect(atlas.setHighlighted).toHaveBeenCalledWith([]);
  vi.advanceTimersByTime(1000);
  expect(push).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
});

it('restores another step of the same tour paused and cancels its old timer', () => {
  tourControls.start('example');
  tourControls.flyEnd();
  runner.cancelHold.mockClear();
  history('lat=1&lng=2&z=15&tour=example&step=1');
  expect(useAtlasStore.getState().tour).toEqual({ id: 'example', step: 1, paused: true });
  expect(useTourStore.getState().active?.run.step).toBe(1);
  expect(runner.cancelHold).toHaveBeenCalled();
});

it('uses defaults for missing or invalid values and exits unknown tours', () => {
  tourControls.start('example');
  useAtlasStore.getState().setYear(1990);
  history('year=nope&tour=missing&z=bad&pitch=50&mode=orbit');
  expect(useAtlasStore.getState().year).toBe(initialAtlasState().year);
  expect(useAtlasStore.getState().selectedId).toBeNull();
  expect(useAtlasStore.getState().tour).toBeNull();
  expect(useTourStore.getState().active).toBeNull();
  expect(atlas.setCamera).toHaveBeenCalledWith({});
});

it('resumes normal URL updates after history restoration and removes its listener on cleanup', () => {
  const { replace } = history('year=1990');
  useAtlasStore.getState().setCamera({ zoom: 18 });
  vi.advanceTimersByTime(250);
  expect(replace).toHaveBeenCalledTimes(1);
  detach?.();
  detach = undefined;
  atlas.setCamera.mockClear();
  window.dispatchEvent(new PopStateEvent('popstate'));
  expect(atlas.setCamera).not.toHaveBeenCalled();
});

it('takes the month from the URL, writes each new one into it, and drops today', () => {
  const month = () => useLifeStore.getState().month;
  const push = vi.spyOn(window.history, 'pushState');
  detach?.();
  window.history.replaceState(null, '', '/example?lat=1&lng=2&z=15&month=4');
  detach = attachUrlSync();
  expect(month()).toBe(4);
  for (const next of [5, 6]) useLifeStore.setState({ month: next });
  vi.advanceTimersByTime(250);
  expect(window.location.search).toBe('?lat=1&lng=2&z=15&month=6');
  useLifeStore.setState({ month: undefined });
  vi.advanceTimersByTime(250);
  expect(window.location.search).toBe('?lat=1&lng=2&z=15');
  // A month is no place to go back to, and it leaves the camera where it is.
  expect(push).not.toHaveBeenCalled();
  expect(atlas.setCamera).not.toHaveBeenCalled();
  history('lat=1&lng=2&z=15&month=11');
  expect(month()).toBe(11);
  history('lat=1&lng=2&z=15&month=nope');
  expect(month()).toBeUndefined();
  // A season that is picked keeps its own where the URL has none.
  const before = { time: 'live', month: undefined } as const;
  useLifeStore.setState({ month: 12, fromSeason: { time: 1140, month: 12, before } });
  history('lat=1&lng=2&z=15');
  expect(month()).toBe(12);
  history('lat=1&lng=2&z=15&month=4');
  expect(month()).toBe(4);
  // But not once the visitor has gone back to today's.
  useLifeStore.setState({ month: undefined });
  history('lat=1&lng=2&z=15');
  expect(month()).toBeUndefined();
});

it('writes each new tilt into the URL, and drops it when off or detached', () => {
  const push = vi.spyOn(window.history, 'pushState');
  const replace = vi.spyOn(window.history, 'replaceState');
  for (const choice of [15, 0, 15] as const) useTiltStore.setState({ choice });
  vi.advanceTimersByTime(250);
  expect(window.location.search).toBe('?lat=1&lng=2&z=15&tilt=15');
  useTiltStore.setState({ choice: 0 });
  vi.advanceTimersByTime(250);
  expect(window.location.search).toBe('?lat=1&lng=2&z=15');
  detach?.();
  detach = undefined;
  useTiltStore.setState({ choice: 15 });
  vi.advanceTimersByTime(250);
  expect(replace).toHaveBeenCalledTimes(2);
  expect(push).not.toHaveBeenCalled();
});

it('leaves the life of the map alone on Back and Forward, but for another month', () => {
  // Whoever hears of the life store starts it over (AtlasCanvas.tsx `setLife`).
  const heard = vi.fn();
  const off = useLifeStore.subscribe(heard);
  history('lat=3&lng=4&z=17&sel=osm:way/1');
  history('lat=3&lng=4&z=18');
  expect(heard).not.toHaveBeenCalled();
  for (const z of [17, 18]) history(`lat=3&lng=4&z=${z}&month=4`);
  expect(heard).toHaveBeenCalledOnce();
  history('lat=3&lng=4&z=18');
  expect(heard).toHaveBeenCalledTimes(2);
  off();
});

it('keeps the tilt through Back and Forward, and says so in the address', () => {
  history('lat=1&lng=2&z=15&tilt=15');
  expect(useTiltStore.getState().choice).toBe(0);
  vi.advanceTimersByTime(250);
  expect(window.location.search).not.toContain('tilt');
});

it('lets go of a season picked by hand when Back brings another month, unless the URL names it', () => {
  const window = { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } };
  const seasons = [{ id: 'winter', window, moment: { day: -13, at: 1140 } }];
  const before = { time: 'live', month: undefined } as const;
  const picked = () =>
    useLifeStore.setState({
      ...{ season: 'winter', time: 1140, month: 12, seasons },
      fromSeason: { time: 1140, month: 12, before },
    });
  const shown = () => {
    const { season, time, month } = useLifeStore.getState();
    return [season, time, month];
  };
  picked();
  history('lat=1&lng=2&z=15&month=4&season=winter');
  expect(shown()).toEqual(['winter', 1140, 4]);
  picked();
  history('lat=1&lng=2&z=15&month=4');
  expect(shown()).toEqual(['auto', 'live', 4]);
  useLifeStore.setState({ season: 'auto', month: undefined, fromSeason: undefined, seasons: undefined }); // prettier-ignore
});
