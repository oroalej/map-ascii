'use client';
import { useEmojiStore, loadEmojiPrefs, saveEmojiPrefs } from '@/state/emoji';

import { createAtlas, DEFAULT_CELLS, type Atlas, type CellSchedule } from '@atlas/renderer';
import { cityTime } from '@atlas/renderer/hud';
import {
  zoomLevel,
  type RuntimeCityLife,
  type RuntimeDialogueCatalog,
  type BBox,
  type ClimateConfig,
  type CityNames,
  type Promenades,
  type BillboardLook,
  type ScreenLook,
  type TrafficMix,
} from '@atlas/shared';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  isCityEmergency,
  isCityGatherings,
  isCityHills,
  isCityLay,
  isCityRelief,
  isCityRunoff,
  isCitySilt,
} from '@/lib/guards';
import {
  cropDateRequested,
  fullUniformsRequested,
  holdBootShadersRequested,
  isDebugRequested,
} from '@/lib/debug';
import { parseLifeHoverPause } from '@/lib/life-hover-config';
import { SMALL_SCREEN } from '@/lib/screen';
import { listenReducedMotion, prefersReducedMotion } from '@/lib/motion';
import { loadFlashlightPrefs, saveFlashlightPrefs, useFlashlightStore } from '@/state/flashlight';
import { lifeSettings, restoreLife, saveLifePrefs, useLifeStore } from '@/state/life';
import {
  loadQualityPref,
  loadQualityTier,
  saveQualityPref,
  saveQualityTier,
  useQualityStore,
} from '@/state/quality';
import { loadSpeechPrefs, saveSpeechPrefs, useSpeechStore } from '@/state/speech';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { isPastShown, useTimelineStore } from '@/state/timeline';
import { loadTiltPref, useTiltStore } from '@/state/tilt';
import { isPickable, useUiStore } from '@/state/ui';
import { parseViewParams } from '@/state/url';
import { scheduleAutomaticJson } from '@/lib/startup';
import { cityJson } from '@/lib/city-json';
import { loadFacades, loadScenes } from '@/lib/content';
import { installProcessions } from '@/lib/processions';
import type { MetaState } from '@/lib/city-meta';
import type { CityOverlay } from '@/lib/overlays';
import styles from './AtlasCanvas.module.css';

let webgl2Supported: boolean | undefined;
const detectWebGL2 = () =>
  (webgl2Supported ??= document.createElement('canvas').getContext('webgl2') !== null);
const subscribeNoop = () => () => {};
/** Small screens keep map cells a little larger (SPEC.md §8), so glyphs stay legible. */
const SMALL_SCREEN_MIN_CELL = 6;
const lifeHoverPause = parseLifeHoverPause(process.env.NEXT_PUBLIC_LIFE_HOVER_PAUSE);

/** The map's cell sizes by zoom (SPEC.md §2 "Cell size"), with a floor on small screens. */
const cellSchedule = (small: boolean): CellSchedule =>
  small
    ? {
        ...DEFAULT_CELLS,
        // A step raised to the floor drops its own height, and takes the schedule's aspect.
        steps: DEFAULT_CELLS.steps.map((s) =>
          s.width >= SMALL_SCREEN_MIN_CELL
            ? s
            : { minZoom: s.minZoom, width: SMALL_SCREEN_MIN_CELL },
        ),
      }
    : DEFAULT_CELLS;

const loadEmergency = cityJson('emergency', isCityEmergency);
const loadRelief = cityJson('relief', isCityRelief);
const loadSilt = cityJson('silt', isCitySilt);
/** Asked for by the renderer with the fields, and in the first hard rain. */
const loadLay = cityJson('lay', isCityLay);
/** With a school or its sports complex close by. */
const loadGatherings = cityJson('gatherings', isCityGatherings);
const loadRunoff = cityJson('runoff', isCityRunoff);
/** And this one with the mountain in view. */
const loadHills = cityJson('hills', isCityHills);

export function AtlasCanvas({
  metaState,
  requestLandmarks,
  slug,
  tilesVersion,
  name,
  subdivisionLabel,
  traffic,
  climate,
  names,
  buildingHeights,
  screens,
  billboards,
  timezone,
  cityLife,
  dialogue,
  utilitiesDerived = false,
  unpaved,
  concrete,
  promenades,
  quarters = false,
  greens = false,
  overlays,
  roofs = false,
  grounds,
  gatherings = false,
  humpsDerived = false,
}: {
  metaState: MetaState;
  requestLandmarks?: (() => void) | undefined;
  utilitiesDerived?: boolean;
  unpaved?: string | undefined;
  concrete?: string | undefined;
  promenades?: Promenades | undefined;
  quarters?: boolean;
  greens?: boolean;
  overlays?: readonly CityOverlay[] | undefined;
  roofs?: boolean;
  /** What they cover (`<slug>.grounds.json`). */
  grounds?: readonly BBox[] | undefined;
  gatherings?: boolean;
  humpsDerived?: boolean;
  slug: string;
  tilesVersion?: string | undefined;
  name: string;
  subdivisionLabel: string;
  traffic?: TrafficMix | undefined;
  climate?: ClimateConfig | undefined;
  names?: CityNames | undefined;
  buildingHeights?: Readonly<Record<string, number>> | undefined;
  screens?: readonly ScreenLook[] | undefined;
  billboards?: readonly BillboardLook[] | undefined;
  timezone?: string | undefined;
  cityLife?: RuntimeCityLife | undefined;
  dialogue?: RuntimeDialogueCatalog | undefined;
}) {
  const landmarkRequest = useRef(requestLandmarks);
  useEffect(() => {
    landmarkRequest.current = requestLandmarks;
  }, [requestLandmarks]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Static export renders on the server, where we optimistically assume support.
  const supported = useSyncExternalStore(subscribeNoop, detectWebGL2, () => true);
  const meta = metaState.status === 'ready' ? metaState.meta : null;
  const atlasInstance = useAtlasInstance((state) => state.atlas);
  const level = useAtlasStore((s) => (s.camera ? zoomLevel(s.camera.zoom) : null));
  const subdivision = useUiStore((s) => s.subdivision);

  useEffect(() => {
    useUiStore.setState({ meta });
    if (!supported || !meta) {
      const status = !supported
        ? 'unsupported'
        : metaState.status === 'invalid'
          ? 'invalid'
          : 'missing';
      const startup = { city: slug, atlas: null, status } as const;
      useUiStore.setState({ startup });
      return () => {
        if (useUiStore.getState().startup === startup) useUiStore.setState({ startup: null });
      };
    }
  }, [meta, metaState.status, supported, slug]);
  const hasMountain = climate?.mountain !== undefined;
  const rainsThere = climate?.mountain?.rain !== undefined;
  useEffect(() => {
    if (!atlasInstance) return;
    let cancelled = false;
    const current = () =>
      !cancelled &&
      useAtlasInstance.getState().atlas === atlasInstance &&
      useUiStore.getState().startup?.city === slug;
    const offProcessions = scheduleAutomaticJson(slug, 'processions', () => {
      void Promise.resolve()
        .then(() => {
          if (!current()) return;
          return installProcessions(slug, atlasInstance, current);
        })
        .catch(() => {});
    });
    const offEmergency = scheduleAutomaticJson(slug, 'emergency', () => {
      void Promise.resolve()
        .then(() => {
          if (!current()) return;
          const config = cityLife?.emergency;
          if (config?.ambulance?.max || config?.police?.max || config?.fire?.max) {
            void loadEmergency(slug)
              .then((data) => {
                if (current()) atlasInstance.setEmergency(data);
              })
              .catch(() => {
                if (current()) atlasInstance.setEmergency(undefined);
              });
          }
        })
        .catch(() => {});
    });
    // Without it the mountain has no clouds, and the map is whole all the same.
    const offRelief = hasMountain
      ? scheduleAutomaticJson(slug, 'relief', () => {
          void loadRelief(slug)
            .then((relief) => {
              if (current()) atlasInstance.setRelief(relief);
            })
            .catch(() => {});
        })
      : undefined;
    // And without this one the rivers rise after rain up there, but stay clear.
    const offSilt = rainsThere
      ? scheduleAutomaticJson(slug, 'silt', () => {
          void loadSilt(slug)
            .then((silt) => {
              if (current()) atlasInstance.setSilt(silt);
            })
            .catch(() => {});
        })
      : undefined;
    return () => {
      cancelled = true;
      offProcessions();
      offEmergency();
      offRelief?.();
      offSilt?.();
    };
  }, [slug, atlasInstance, cityLife, hasMountain, rainsThere]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !supported || !meta) return;
    const store = useAtlasStore.getState();
    // A camera already in the store (e.g. after a remount) wins; else the URL's, over the
    // city's default view. Only lat, lng, and zoom are taken from the meta: meta files built
    // before the map went flat also carry pitch and bearing.
    const { lat, lng, zoom } = meta.defaultCamera;
    const linked = parseViewParams(window.location.search);
    const camera = store.camera ?? { lat, lng, zoom, ...linked.camera };
    store.initCamera(camera);
    // The life layer's settings are remembered in this browser; its month is the URL's.
    const { day } = cityTime(new Date(), { timezone, lng: camera.lng });
    const month = useLifeStore.getState().month ?? linked.month;
    restoreLife(slug, cityLife?.seasons, day, month, linked.season);
    const speechPrefs = dialogue
      ? loadSpeechPrefs(slug, dialogue)
      : { enabled: false, translation: null };
    useSpeechStore.setState(speechPrefs);
    const emojiPrefs = loadEmojiPrefs(slug);
    useEmojiStore.setState(emojiPrefs);
    const flashlight = loadFlashlightPrefs();
    useFlashlightStore.setState(flashlight);
    const quality = loadQualityPref();
    useQualityStore.setState({ choice: quality });
    const tilt = linked.tilt ?? loadTiltPref();
    useTiltStore.setState({ choice: tilt });
    let atlas: Atlas;
    let past = isPastShown();
    delete canvas.dataset.detail;
    try {
      atlas = createAtlas(canvas, {
        lifeHoverPause,
        quality,
        qualityTier: loadQualityTier(),
        tilt,
        utilities: { derive: utilitiesDerived },
        unpaved,
        concrete,
        promenades,
        quartersUrl: quarters ? `/tiles/${slug}.quarters.json` : undefined,
        greensUrl: greens ? `/tiles/${slug}.greens.pmtiles` : undefined,
        overlays: overlays?.map(({ name, cover }) => ({
          url: `/tiles/${slug}.${name}.pmtiles`,
          cover,
        })),
        roofsUrl: roofs ? `/tiles/${slug}.roofs.json` : undefined,
        grounds: grounds && { url: `/tiles/${slug}.grounds.json`, boxes: grounds },
        humps: { derive: humpsDerived },
        tilesUrl: `/tiles/${slug}.pmtiles`,
        tilesVersion,
        theme: store.theme,
        cells: cellSchedule(window.matchMedia(SMALL_SCREEN).matches),
        bounds: meta.regionBounds,
        initialCamera: camera,
        year: store.year,
        reducedMotion: prefersReducedMotion(),
        gpuTiming: isDebugRequested(),
        fullUniforms: fullUniformsRequested(),
        holdBootShaders: holdBootShadersRequested(),
        cropDate: cropDateRequested(),
        profiling: isDebugRequested(),
        interactive: (feature) => {
          if (feature?.landmarkId) landmarkRequest.current?.();
          return isPickable(feature, useUiStore.getState());
        },
        life: lifeSettings(useLifeStore.getState(), past),
        traffic,
        climate,
        names,
        buildingHeights,
        facades: buildingHeights && (() => loadFacades(slug)),
        screens,
        billboards,
        runoff: climate?.runoff && (() => loadRunoff(slug)),
        hills: climate?.mountain && (() => loadHills(slug)),
        lay: climate?.crops?.lay && (() => loadLay(slug)),
        gatherings: gatherings ? () => loadGatherings(slug) : undefined,
        timezone,
        cityLife,
        dialogue,
        scenes: dialogue && (() => loadScenes(slug)),
        speech: speechPrefs.enabled,
        emoji: emojiPrefs.enabled,
        flashlight: flashlight.enabled,
      });
    } catch (error) {
      console.error('Could not initialize the atlas', error);
      const status = canvas.getContext('webgl2') ? 'error' : 'unsupported';
      const startup = { city: slug, atlas: null, status } as const;
      useUiStore.setState({ startup });
      return () => {
        if (useUiStore.getState().startup === startup) useUiStore.setState({ startup: null });
      };
    }
    // The atlas clamps the camera to the region; start the store from where it really is.
    store.initCamera(atlas.getCamera());
    useAtlasInstance.setState({ atlas, canvas });
    useUiStore.setState({ startup: { city: slug, atlas, status: 'drawing' }, processions: [] });
    const markReady = () => {
      if (useAtlasInstance.getState().atlas === atlas)
        useUiStore.setState({ startup: { city: slug, atlas, status: 'ready' } });
    };
    /** What a season has set is not for the years before today's map. */
    const turnYear = () => {
      if (past === isPastShown()) return;
      past = !past;
      const prefs = useLifeStore.getState();
      if (prefs.picked) atlas.setLife(lifeSettings(prefs, past));
    };
    const offs = [
      useQualityStore.subscribe(({ choice }) => {
        atlas.setQuality(choice);
        saveQualityPref(choice);
      }),
      useTiltStore.subscribe(({ choice }) => atlas.setTilt(choice)),
      useSpeechStore.subscribe((prefs, previous) => {
        if (prefs.enabled !== previous.enabled) atlas.setSpeech(prefs.enabled);
        saveSpeechPrefs(slug, prefs);
      }),
      useEmojiStore.subscribe((prefs, previous) => {
        if (prefs.enabled !== previous.enabled) atlas.setEmoji(prefs.enabled);
        saveEmojiPrefs(slug, prefs);
      }),
      useFlashlightStore.subscribe((prefs) => {
        atlas.setFlashlight(prefs.enabled);
        saveFlashlightPrefs(prefs);
      }),
      listenReducedMotion(atlas),
      atlas.on('camerachange', (next) => useAtlasStore.getState().setCamera(next)),
      atlas.on('ready', markReady),
      // For e2e: the full shaders are drawing, not the boot ones.
      atlas.on('detailready', () => {
        canvas.dataset.detail = 'ready';
      }),
      atlas.on('qualitychange', ({ choice, tier }) => {
        if (choice === 'auto') saveQualityTier(tier);
      }),
      atlas.on('contextlost', () => {
        delete canvas.dataset.detail;
        useUiStore.setState({ startup: { city: slug, atlas, status: 'restoring' } });
      }),
      atlas.on('contextrestored', () => {
        useUiStore.setState({ startup: { city: slug, atlas, status: 'drawing' } });
      }),
      atlas.on('procession', (run) => useUiStore.setState({ procession: run })),
      useLifeStore.subscribe((prefs) => {
        atlas.setLife(lifeSettings(prefs, past));
        saveLifePrefs(slug, prefs);
      }),
      useAtlasStore.subscribe(turnYear),
      useTimelineStore.subscribe(turnYear),
    ];
    // Subscribe first, then recover readiness emitted before the React effect.
    if (atlas.getStats().readyMs !== null) markReady();
    return () => {
      for (const off of offs) off();
      if (useUiStore.getState().startup?.atlas === atlas)
        useUiStore.setState({ procession: null, processions: [], startup: null });
      if (useAtlasInstance.getState().atlas === atlas)
        useAtlasInstance.setState({ atlas: null, canvas: null });
      atlas.destroy();
    };
  }, [
    supported,
    meta,
    slug,
    tilesVersion,
    traffic,
    climate,
    names,
    buildingHeights,
    screens,
    billboards,
    timezone,
    cityLife,
    dialogue,
    utilitiesDerived,
    unpaved,
    concrete,
    promenades,
    quarters,
    greens,
    overlays,
    roofs,
    grounds,
    gatherings,
    humpsDerived,
  ]);

  if (!supported) return null;
  return (
    <canvas
      ref={canvasRef}
      className={styles.canvas}
      aria-label={[
        `Map of ${name}`,
        level && `${level} level`,
        subdivision &&
          `${subdivisionLabel} ${subdivision.approximate ? 'about ' : ''}${subdivision.name}`,
      ]
        .filter(Boolean)
        .join(', ')}
      // Focusable so the map's keyboard controls (+/-, arrow keys) work.
      tabIndex={0}
    />
  );
}
