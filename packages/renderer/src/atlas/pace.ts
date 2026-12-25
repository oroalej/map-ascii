import { coarsened } from '../density';
import { GpuTimer } from '../gpu-timer';
import { LightPace } from '../pacing';
import { TIERS } from '../quality';
import { resize } from './picture';
import type { AtlasState } from './state';

/** When a frame is drawn, what it takes, and which quality tier that makes. */
export class PaceState {
  gpuRenderer: string | null;
  previousDraw: { at: number; cpuMs: number } | undefined;
  qualityWarmupDraw = true;
  lastDraw = -Infinity;

  /** The ideal time of the last drawn frame, which pacing keeps to (pacing.ts `nextAnchor`). */
  frameAnchor = -Infinity;

  /** Whether the idle animation keeps the interactive rate: frames are cheap, and it shows. */
  framesLight = false;
  readonly lightPace = new LightPace();

  /** Timing stats (`getStats`): when recent frames were drawn, and smoothed durations. */
  readonly drawTimes: number[] = [];
  frameMs = 0;
  cellPassMs = 0;
  crownPassMs = 0;
  lifeMs = 0;
  gpuTimer: GpuTimer;

  /** How long the display takes with such a picture (smoothed), and whether it is at one. */
  stillCostMs = 0;
  stillPending = false;

  /** Whether the last frame kept to the interactive rate by itself. */
  lightRan = false;

  constructor(atlas: AtlasState) {
    this.gpuRenderer = readGpuRenderer(atlas);
    this.gpuTimer = createGpuTimer(atlas);
  }
}

export const readGpuRenderer = (atlas: AtlasState): string | null => {
  if (!atlas.options.profiling) return null;
  const ext = atlas.gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? (atlas.gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string) : null;
};

export const resetQualitySamples = (atlas: AtlasState) => {
  atlas.quality.reset();
  atlas.pace.previousDraw = undefined;
  atlas.pace.qualityWarmupDraw = true;
};

export const createGpuTimer = (atlas: AtlasState) =>
  new GpuTimer(atlas.gl, atlas.options.gpuTiming ?? false, (ms) =>
    atlas.profiler?.gauge('gpu', ms),
  );

/** Go up or down a quality tier, once Auto has seen enough. */
export const chooseTier = (atlas: AtlasState, now: number) => {
  const deviceDpr = window.devicePixelRatio || 1;
  // A tier with another pixel ratio or cell floor resizes the targets, so it waits for quiet.
  const nextTier = atlas.quality.decide(
    now,
    !atlas.travel.flight && now - atlas.lastInput >= 1000,
    (tier) => Math.min(deviceDpr, TIERS[tier]!.knobs.maxDpr) + 100 * TIERS[tier]!.knobs.minCell,
  );
  if (nextTier !== undefined) {
    const nextKnobs = TIERS[nextTier]!.knobs;
    // Only a change in the pixel ratio actually drawn resizes the targets.
    if (Math.min(deviceDpr, nextKnobs.maxDpr) !== atlas.dpr) atlas.sizeDirty = true;
    if (nextKnobs.minCell !== atlas.knobs.minCell) {
      atlas.schedule = coarsened(atlas.fullSchedule, nextKnobs.minCell);
      atlas.sizeDirty = true;
    }
    atlas.knobs = nextKnobs;
    atlas.drawDirty = true;
    resetQualitySamples(atlas);
    atlas.emit('qualitychange', atlas.quality.state);
    if (atlas.sizeDirty) {
      atlas.sizeDirty = false;
      resize(atlas);
    }
  }
};
