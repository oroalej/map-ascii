import type { Atlas } from '@atlas/renderer';
import type { Tour } from '@atlas/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLifeStore } from './life';
import { playControls, usePlayStore } from './play';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from './store';
import { setTourRunner, tourControls, useTourStore } from './tour';
import { attachUrlSync } from './useUrlSync';
import { selectPlace } from './selection';
import { useUiStore } from './ui';

let detach: (() => void) | undefined;
const camera = { lat: 1, lng: 2, zoom: 15 };
const tour: Tour = {
  id: 'tour/example',
  title: { en: 'Example' },
  status: 'draft',
  steps: [0, 1].map((i) => ({ camera, duration_ms: 1000, narration: { en: String(i) } })),
};
const atlas = { setCamera: vi.fn(), setHighlighted: vi.fn(), stopFollowing: vi.fn() };
const runner = { show: vi.fn(), hold: vi.fn(), cancelHold: vi.fn(), stop: vi.fn() };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  usePlayStore.setState({ kind: null, perched: false });
  useLifeStore.setState({ enabled: true });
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
  useLifeStore.setState({ month: undefined });
  setTourRunner(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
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

const kind = () => usePlayStore.getState().kind;
/** Load the page anew at a link. */
const load = (search: string) => {
  detach?.();
  window.history.replaceState(null, '', `/example?${search}`);
  detach = attachUrlSync();
};

it('opens a link as whoever it names, with its facts, and writes nothing yet', () => {
  const push = vi.spyOn(window.history, 'pushState');
  load('lat=1&lng=2&z=15&sel=osm:way/1&play=person');
  expect(kind()).toBe('person');
  expect(useAtlasStore.getState().selectedId).toBe('osm:way/1');
  useAtlasStore.getState().setCamera({ zoom: 20 });
  vi.advanceTimersByTime(250);
  expect(window.location.search).toBe('?lat=1&lng=2&z=20&sel=osm:way/1&play=person');
  expect(push).not.toHaveBeenCalled();
});

it('lets a tour in the same link win, and ignores someone who cannot be', () => {
  load('lat=1&lng=2&z=15&tour=example&step=1&play=person');
  expect(kind()).toBeNull();
  expect(useTourStore.getState().active?.run.step).toBe(1);
  useLifeStore.setState({ enabled: false });
  load('lat=1&lng=2&z=15&play=bird');
  expect(kind()).toBeNull();
  load('lat=1&lng=2&z=15&play=dog');
  expect(kind()).toBeNull();
});

it('gives playing one history entry, however far one goes and whoever one becomes', () => {
  const push = vi.spyOn(window.history, 'pushState');
  const replace = vi.spyOn(window.history, 'replaceState');
  playControls.start('person');
  expect(window.location.search).toBe('?lat=1&lng=2&z=15&play=person');
  expect(push).toHaveBeenCalledOnce();
  for (let i = 1; i <= 4; i++) {
    useAtlasStore.getState().setCamera({ lng: 2 + i / 1000 });
    vi.advanceTimersByTime(500);
  }
  expect(replace).toHaveBeenCalledTimes(4);
  playControls.start('car');
  usePlayStore.setState({ perched: true });
  vi.advanceTimersByTime(250);
  expect(window.location.search).toBe('?lat=1&lng=2.004&z=15&play=car');
  playControls.stop();
  vi.advanceTimersByTime(250);
  expect(window.location.search).toBe('?lat=1&lng=2.004&z=15');
  expect(push).toHaveBeenCalledOnce();
});

it('stops before Back moves the camera, and starts again from there', () => {
  playControls.start('car');
  const kinds: unknown[] = [];
  const off = usePlayStore.subscribe((s) => kinds.push(s.kind));
  atlas.setCamera.mockImplementationOnce(() => kinds.push('camera'));
  const { push, replace } = history('lat=3&lng=4&z=19&play=car');
  expect(kinds).toEqual([null, 'camera', 'car']);
  vi.advanceTimersByTime(1000);
  expect(push).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
  history('lat=1&lng=2&z=15');
  expect(kind()).toBeNull();
  off();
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
