import type { Atlas } from '@atlas/renderer';
import type { CityHistory } from '@atlas/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { historyFixture } from '@/components/history-fixtures.test-utils';
import { useLifeStore } from './life';
import { canPlay, playControls, usePlayStore } from './play';
import { selectPlace } from './selection';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from './store';
import { useTimelineStore } from './timeline';
import { tourControls, useTourStore } from './tour';

let reduced: boolean;
const stopFollowing = vi.fn();
const kind = () => usePlayStore.getState().kind;

beforeEach(() => {
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  useLifeStore.setState({ enabled: true });
  useAtlasStore.setState(initialAtlasState());
  usePlayStore.setState({ kind: null, perched: false });
  useAtlasInstance.setState({ atlas: { stopFollowing } as unknown as Atlas });
});
afterEach(() => {
  useAtlasInstance.setState({ atlas: null });
  useTimelineStore.setState({ history: null });
  useTourStore.setState({ tours: [], active: null, dataStatus: 'unloaded' });
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** A year before the present-day map begins. */
const past = (history: CityHistory) => {
  useTimelineStore.setState({ history });
  useAtlasStore.setState({ year: history.stops[0]!.year });
};

it('takes the camera and the keys from whatever else has them', () => {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  document.body.append(canvas);
  const camera = { lat: 1, lng: 2, zoom: 15 };
  useTourStore.setState({
    dataStatus: 'ready',
    tours: [
      {
        id: 'tour/example',
        title: { en: 'Example' },
        status: 'draft',
        steps: [{ camera, duration_ms: 1000, narration: { en: 'One' } }],
      },
    ],
  });
  tourControls.restore('example', 0);
  tourControls.resume();
  expect(useTourStore.getState().active?.run.paused).toBe(false);
  selectPlace('osm:way/1');
  playControls.start('car');
  expect(kind()).toBe('car');
  expect(useTourStore.getState().active?.run).toMatchObject({ paused: true, grabbed: true });
  expect(stopFollowing).toHaveBeenCalledOnce();
  expect(useAtlasStore.getState().selectedId).toBeNull();
  expect(document.activeElement).toBe(canvas);
});

it('pauses a timeline that would fly off to its next moment, and lets the years go by', () => {
  const start = (visiting: boolean) => {
    useTimelineStore.setState({ visiting });
    useAtlasStore.setState({ playing: true });
    useTimelineStore.setState({ flying: true });
    playControls.start('person');
    expect(useTimelineStore.getState().flying).toBe(false);
    return useAtlasStore.getState().playing;
  };
  expect(start(true)).toBe(false);
  playControls.stop();
  expect(start(false)).toBe(true);
  useTimelineStore.setState({ visiting: true });
});

it('starts a new one off the ground, and leaves the same one be', () => {
  playControls.start('bird');
  usePlayStore.setState({ perched: true });
  playControls.start('bird');
  expect(usePlayStore.getState()).toEqual({ kind: 'bird', perched: true });
  playControls.start('person');
  expect(usePlayStore.getState()).toEqual({ kind: 'person', perched: false });
  playControls.stop();
  expect(kind()).toBeNull();
});

it('lets nobody play without Life or with reduced motion, and no car into the past', () => {
  expect([canPlay('person'), canPlay('car'), canPlay('bird')]).toEqual([true, true, true]);
  past(historyFixture);
  expect([canPlay('person'), canPlay('car'), canPlay('bird')]).toEqual([true, false, true]);
  reduced = true;
  expect(canPlay('bird')).toBe(false);
  reduced = false;
  useLifeStore.setState({ enabled: false });
  expect(canPlay('bird')).toBe(false);
});

it('becomes who a link names if it can, and nobody otherwise, keeping its facts open', () => {
  selectPlace('osm:way/1');
  playControls.restoreFromUrl('person');
  expect(kind()).toBe('person');
  expect(useAtlasStore.getState().selectedId).toBe('osm:way/1');
  past(historyFixture);
  playControls.restoreFromUrl('car');
  expect(kind()).toBeNull();
  playControls.restoreFromUrl('bird');
  playControls.restoreFromUrl(null);
  expect(kind()).toBeNull();
});
