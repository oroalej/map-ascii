import {
  encodeRunoff,
  runtimeClimate,
  type CityMeta,
  type ClimateConfig,
  type Relief,
  type RunoffData,
  type Silt,
} from '@atlas/shared';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useFlashlightStore } from '@/state/flashlight';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { useTiltStore } from '@/state/tilt';
import { useUiStore } from '@/state/ui';
import { AtlasCanvas } from './AtlasCanvas';
import { eventFixtures } from './procession-fixtures.test-utils';
import { emergencyFixture } from './emergency-fixtures.test-utils';
import { loadLandmarks } from '@/lib/content';
import { attachUrlSync } from '@/state/useUrlSync';

const mock = vi.hoisted(() => ({ createAtlas: vi.fn() }));
/** Two by two cells of ground, and a climate with a mountain on it. */
const reliefFixture: Relief = {
  bounds: [0, 1, 4, 5],
  cols: 2,
  rows: 2,
  unit: 10,
  heights: [0, 90, 0, 40],
};
/** And a river on it. */
const siltFixture: Silt = {
  reaches: [{ line: [0, 0, 1, 1], half: [50, 50], own: { from: 0, part: 1 } }],
};
const mountainClimate: ClimateConfig = {
  wind: [],
  default: { from: 90, strength: 'breeze' },
  source: 'Fixture',
  mountain: {
    name: { en: 'Fixture Mountain' },
    view: { lat: 3, lng: 2, zoom: 15 },
    foot: 100,
    clouds: {
      hours: [
        [6, 0.1, 1500],
        [15, 0.9, 700],
      ],
      months: Array<number>(12).fill(1),
      cap: Array<number>(12).fill(0.2),
    },
    rain: {
      river: { name: { en: 'Fixture River' }, view: { lat: 0, lng: 0, zoom: 17 } },
      source: 'Fixture',
    },
    source: 'Fixture',
  },
};
vi.mock('@atlas/renderer', () => ({ createAtlas: mock.createAtlas, DEFAULT_CELLS: { steps: [] } }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  mock.createAtlas.mockReset();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

it.each([
  'absent',
  'zero',
  'late',
  '404',
  'malformed',
  'zoom-floor',
  'pointer',
  'recovery',
] as const)(
  'creates the map before optional geography arrives (%s) and installs it in place',
  async (mode) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    let tileFrame = mode === 'late';
    const handlers = new Map<string, () => void>();
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as WebGL2RenderingContext,
    );
    const meta: CityMeta = {
      slug: `fixture-${mode}`,
      name: { en: 'Fixture' },
      subdivisionLabel: { en: 'district' },
      languages: ['en'],
      bounds: [1, 2, 3, 4],
      regionBounds: [0, 1, 4, 5],
      defaultCamera: { lat: 3, lng: 2, zoom: 14 },
      yearRange: [1900, 2026],
      attribution: ['A credit'],
    };
    let finishEvents!: (value: Response) => void;
    const events = new Promise<Response>((resolve) => {
      finishEvents = resolve;
    });
    const routes = [eventFixtures[0]!];
    let finishEmergency!: (value: Response) => void;
    const emergency = new Promise<Response>((done) => {
      finishEmergency = done;
    });
    const mountain = ['late', 'recovery', '404', 'malformed'].includes(mode);
    const cityLife =
      mode === 'absent'
        ? undefined
        : {
            source: 'Fixture',
            emergency: {
              source: 'Fixture',
              ambulance: {
                max: mode === 'zero' ? 0 : 1,
                interval_s: [1, 1] as [number, number],
                dwell_s: [1, 1] as [number, number],
              },
            },
          };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.endsWith('.meta.json')
          ? Promise.resolve({ ok: true, json: () => Promise.resolve(meta) })
          : url.endsWith('.landmarks.json')
            ? Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
            : url.endsWith('.emergency.json')
              ? emergency
              : url.endsWith('.relief.json') || url.endsWith('.silt.json')
                ? Promise.resolve({
                    ok: mode !== '404',
                    json: () =>
                      Promise.resolve(
                        mode === 'malformed'
                          ? {}
                          : url.endsWith('.silt.json')
                            ? siltFixture
                            : reliefFixture,
                      ),
                  })
                : events,
      ),
    );
    const atlas = {
      getStats: () => ({ hasDrawnTileFrame: tileFrame, readyMs: tileFrame ? 42 : null }),
      getCamera: () => ({ ...meta.defaultCamera, zoom: mode === 'zoom-floor' ? 15 : 14 }),
      on: (event: string, handler: () => void) => {
        handlers.set(event, handler);
        return () => {
          handlers.delete(event);
        };
      },
      setProcessions: vi.fn(),
      setEmergency: vi.fn(),
      setRelief: vi.fn(),
      setSilt: vi.fn(),
      destroy: vi.fn(),
      setQuality: vi.fn(),
      setTilt: vi.fn(),
      setSpeech: vi.fn(),
      setFlashlight: vi.fn(),
      setLife: vi.fn(),
      setReducedMotion: vi.fn(),
    };
    mock.createAtlas.mockReturnValue(atlas);
    useAtlasInstance.setState({ atlas: null });
    useAtlasStore.setState({ camera: null, selectedId: null, tour: null });
    let detachUrlSync: (() => void) | undefined;
    if (mode === 'zoom-floor') {
      vi.useFakeTimers();
      window.history.replaceState(null, '', '/fixture?z=10&month=5&tilt=30');
      detachUrlSync = attachUrlSync();
    }
    window.localStorage.setItem('atlas.quality.tier', '2');
    window.localStorage.setItem('atlas.flashlight', 'false');
    window.localStorage.setItem('atlas.tilt', '15');
    const container = document.createElement('div'),
      root = createRoot(container);
    document.body.append(container);
    try {
      await act(async () => {
        root.render(
          createElement(AtlasCanvas, {
            tilesVersion: '1234abcd',
            requestLandmarks:
              mode === 'pointer'
                ? () => {
                    void loadLandmarks(`fixture-${mode}`);
                  }
                : undefined,
            metaState: { status: 'ready', meta },
            slug: `fixture-${mode}`,
            name: 'Fixture',
            subdivisionLabel: 'district',
            cityLife,
            climate: mountain ? mountainClimate : undefined,
          }),
        );
        await Promise.resolve();
      });
      expect(mock.createAtlas.mock.calls[0]![1]).toMatchObject({
        tilesVersion: '1234abcd',
        qualityTier: 2,
        flashlight: false,
        // A link's tilt goes before the remembered one.
        tilt: mode === 'zoom-floor' ? 30 : 15,
      });
      expect(mock.createAtlas).toHaveBeenCalledTimes(1);
      act(() => useFlashlightStore.setState({ enabled: true }));
      expect(atlas.setFlashlight.mock.calls).toEqual([[true]]);
      expect(window.localStorage.getItem('atlas.flashlight')).toBe('true');
      if (mode === 'late') {
        act(() => useTiltStore.setState({ choice: 0 }));
        expect(atlas.setTilt.mock.calls).toEqual([[0]]);
      }
      const element = container.querySelector('canvas')!;
      expect(element.dataset.detail).toBeUndefined();
      handlers.get('detailready')!();
      expect(element.dataset.detail).toBe('ready');
      const qualityChange = handlers.get('qualitychange') as unknown as (state: {
        choice: string;
        tier: number;
      }) => void;
      qualityChange({ choice: 'auto', tier: 3 });
      expect(window.localStorage.getItem('atlas.quality.tier')).toBe('3');
      qualityChange({ choice: 'low', tier: 1 });
      expect(window.localStorage.getItem('atlas.quality.tier')).toBe('3');
      window.localStorage.removeItem('atlas.quality.tier');
      if (mode === 'zoom-floor') {
        expect(mock.createAtlas.mock.calls[0]![1]).toMatchObject({
          initialCamera: { zoom: 10 },
          life: { month: 5 },
        });
        expect(useAtlasStore.getState().camera?.zoom).toBe(15);
        act(() => {
          vi.advanceTimersByTime(250);
        });
        expect(new URLSearchParams(window.location.search).get('z')).toBe('15');
        expect(new URLSearchParams(window.location.search).get('month')).toBe('5');
        expect(new URLSearchParams(window.location.search).get('tilt')).toBe('30');
        expect(window.localStorage.getItem('atlas.tilt')).toBe('15');
      }
      if (mode === 'pointer') {
        const { interactive } = mock.createAtlas.mock.calls[0]![1] as {
          interactive: (feature: unknown) => boolean;
        };
        const feature = { id: 'osm:way/1', class: 'landmark', landmarkId: 'landmark/test' };
        expect(interactive(feature)).toBe(false);
        expect(interactive(feature)).toBe(false);
        expect(fetch).toHaveBeenCalledTimes(1);
      } else if (mode !== 'late') expect(fetch).not.toHaveBeenCalled();
      expect(useUiStore.getState().startup?.status).toBe(mode === 'late' ? 'ready' : 'drawing');
      await act(async () => {
        tileFrame = true;
        handlers.get('ready')!();
        await Promise.resolve();
      });
      expect(useUiStore.getState().startup?.status).toBe('ready');
      if (mode === 'recovery') {
        act(() => handlers.get('contextlost')!());
        expect(useUiStore.getState().startup?.status).toBe('restoring');
        act(() => handlers.get('contextrestored')!());
        expect(useUiStore.getState().startup?.status).toBe('drawing');
        await act(async () => {
          tileFrame = true;
          handlers.get('ready')!();
          await Promise.resolve();
        });
        expect(useUiStore.getState().startup?.status).toBe('ready');
      }
      const requests = vi
        .mocked(fetch)
        .mock.calls.map(([url]) =>
          typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
        );
      expect(requests.some((url) => url.endsWith('.emergency.json'))).toBe(
        mode !== 'absent' && mode !== 'zero',
      );
      for (const file of ['.relief.json', '.silt.json'])
        expect(requests.filter((url) => url.endsWith(file))).toHaveLength(mountain ? 1 : 0);
      expect(useUiStore.getState().processions).toEqual([]);
      await act(async () => {
        finishEvents({
          ok: true,
          json: () => Promise.resolve({ processions: routes }),
        } as Response);
        await events;
      });
      expect(atlas.setProcessions).toHaveBeenLastCalledWith(routes);
      expect(atlas.setRelief.mock.calls).toEqual(
        mode === 'late' || mode === 'recovery' ? [[reliefFixture]] : [],
      );
      expect(atlas.setSilt.mock.calls).toEqual(
        mode === 'late' || mode === 'recovery' ? [[siltFixture]] : [],
      );
      expect(useUiStore.getState().processions).toEqual(routes);
      expect(mock.createAtlas.mock.calls[0]![1]).toMatchObject({ tilesVersion: '1234abcd' });
      expect(mock.createAtlas).toHaveBeenCalledTimes(1);
      expect(atlas.destroy).not.toHaveBeenCalled();
      if (mode !== 'absent' && mode !== 'zero') {
        await act(async () => {
          finishEmergency({
            ok: mode !== '404',
            json: () => Promise.resolve(mode === 'malformed' ? { version: 8 } : emergencyFixture),
          } as Response);
          await emergency;
        });
        expect(atlas.setEmergency).toHaveBeenLastCalledWith(
          mode === 'late' || mode === 'zoom-floor' || mode === 'pointer' || mode === 'recovery'
            ? emergencyFixture
            : undefined,
        );
        expect(mock.createAtlas.mock.calls[0]![1]).toMatchObject({ tilesVersion: '1234abcd' });
        expect(mock.createAtlas).toHaveBeenCalledTimes(1);
      }
    } finally {
      detachUrlSync?.();
      act(() => root.unmount());
      container.remove();
    }
  },
);

it.each([true, false])(
  'leaves the files of the rainwater and of the scenes to the renderer, in a city that has them (%s)',
  async (has) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as WebGL2RenderingContext,
    );
    const slug = `rain-${has}`;
    const data = encodeRunoff({ streams: [], mouths: [], source: 'Synthetic' });
    const answers = [
      { ok: false, status: 503 },
      { ok: true, status: 200, json: () => Promise.resolve(data) },
    ];
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        requests.push(url);
        return Promise.resolve(
          url.endsWith('.runoff.json') ? answers.shift() : { ok: false, status: 404 },
        );
      }),
    );
    const handlers = new Map<string, () => void>();
    mock.createAtlas.mockReturnValue({
      getStats: () => ({ hasDrawnTileFrame: true, readyMs: null }),
      getCamera: () => ({ lat: 3, lng: 2, zoom: 14 }),
      on: (event: string, handler: () => void) => {
        handlers.set(event, handler);
        return () => {};
      },
      setProcessions: vi.fn(),
      setReducedMotion: vi.fn(),
      destroy: vi.fn(),
    });
    useAtlasInstance.setState({ atlas: null });
    useAtlasStore.setState({ camera: null });
    const root = createRoot(document.createElement('div'));
    const meta: CityMeta = {
      slug,
      name: { en: 'Fixture' },
      subdivisionLabel: { en: 'district' },
      languages: ['en'],
      bounds: [1, 2, 3, 4],
      regionBounds: [0, 1, 4, 5],
      defaultCamera: { lat: 3, lng: 2, zoom: 14 },
      yearRange: [1900, 2026],
      attribution: [],
    };
    try {
      await act(async () => {
        root.render(
          createElement(AtlasCanvas, {
            slug,
            name: 'Fixture',
            subdivisionLabel: 'district',
            metaState: { status: 'ready', meta },
            // As a page carries it: switched on, without what its source says.
            climate: runtimeClimate({
              wind: [],
              default: { from: 90, strength: 'breeze' },
              source: 'Synthetic',
              ...(has && { runoff: { source: 'Synthetic' } }),
            }),
            ...(has && {
              dialogue: { native: { code: 'en', label: 'English' }, translations: [] },
            }),
          }),
        );
        await Promise.resolve();
      });
      await act(async () => {
        handlers.get('ready')!();
        await new Promise((done) => setTimeout(done));
      });
      // What is fetched by itself once the map stands has come by now, and this is no part of it.
      expect(requests).toContain(`/tiles/${slug}.processions.json`);
      expect(requests.filter((url) => url.includes('runoff'))).toEqual([]);
      const { runoff, scenes } = mock.createAtlas.mock.calls[0]![1] as {
        runoff?: () => Promise<RunoffData>;
        scenes?: () => Promise<unknown>;
      };
      if (!has) return expect([runoff, scenes]).toEqual([undefined, undefined]);
      await expect(scenes!()).rejects.toThrow(`/scenes/${slug}.json`);
      await expect(runoff!()).rejects.toThrow('503');
      // The next rain asks anew.
      await expect(runoff!()).resolves.toEqual(data);
      expect(requests.filter((url) => url.includes('runoff'))).toEqual(
        Array(2).fill(`/tiles/${slug}.runoff.json`),
      );
    } finally {
      act(() => root.unmount());
    }
  },
);

it.each([true, false])(
  'reports initialization failure according to the actual canvas context (available %s)',
  async (available) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      available ? ({} as WebGL2RenderingContext) : null,
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('shader compilation failed');
    mock.createAtlas.mockImplementation(() => {
      throw error;
    });
    useAtlasInstance.setState({ atlas: null });
    useAtlasStore.setState({ camera: null });
    const root = createRoot(document.createElement('div'));
    const meta: CityMeta = {
      slug: 'error',
      name: { en: 'Error fixture' },
      subdivisionLabel: { en: 'district' },
      languages: ['en'],
      bounds: [0, 0, 1, 1],
      regionBounds: [0, 0, 1, 1],
      defaultCamera: { lat: 0.5, lng: 0.5, zoom: 15 },
      yearRange: [1900, 2026],
      attribution: [],
    };
    try {
      await act(async () => {
        root.render(
          createElement(AtlasCanvas, {
            slug: 'error',
            name: 'Error fixture',
            subdivisionLabel: 'district',
            metaState: { status: 'ready', meta },
          }),
        );
        await Promise.resolve();
      });
      expect(logged).toHaveBeenCalledWith('Could not initialize the atlas', error);
      expect(useUiStore.getState().startup?.status).toBe(available ? 'error' : 'unsupported');
      expect(useAtlasInstance.getState().atlas).toBeNull();
    } finally {
      act(() => root.unmount());
    }
    expect(useUiStore.getState().startup).toBeNull();
  },
);
