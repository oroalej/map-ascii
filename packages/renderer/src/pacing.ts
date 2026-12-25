/**
 * When the frame loop draws its animation (water, trees in the wind, agents, a selection's
 * shimmer): every frame just after input, else at an idle rate, and not at all while no one can
 * watch it (reduced motion, a hidden or unfocused tab, the map scrolled off screen). A frame
 * that has something new to show (tiles, the camera, the time of day) still draws; this only
 * decides whether the map moves on its own.
 */

import { MAX_STEP_S } from './life/config';

/** While idle with costly frames, animation redraws at most this often (30 fps). */
export const IDLE_FRAME_MS = 1000 / 30;
/** Interaction (input, camera moves, the animation just after them) draws at most this often. */
export const ACTIVE_FRAME_MS = 1000 / 60;
/**
 * How early a frame may come and still count as due: rAF timestamps jitter around the display's
 * period, so an exact interval would skip every other 60 Hz tick (33 ms, then 50 ms).
 */
export const PACING_SLACK_MS = 4;
/**
 * How often what stands still is drawn again while the camera rests: its wind, waves and lights go
 * by whole characters, which no one sees change faster. Whoever moves is drawn every frame.
 */
export const STILL_FRAME_MS = 100;
/** The same while fireworks or spirits are in the picture, which fly. */
export const LIVELY_FRAME_MS = 50;
/** The most of a slow machine's time it may take, and how old it may get there, ms. */
const STILL_SHARE = 1 / 3,
  STILL_MOST_MS = 500;
/** How long such a picture took, from its frame at `drawnAt` to the next; a pause is no cost. */
export const stillCost = (now: number, drawnAt: number) => Math.min(now - drawnAt, STILL_MOST_MS);
/** Smoothing for what is timed here and in atlas/frame.ts: each new sample's weight. */
const SAMPLE_WEIGHT = 0.1;
export const smooth = (average: number, sample: number) =>
  average === 0 ? sample : average + (sample - average) * SAMPLE_WEIGHT;
/** How long after input the loop keeps drawing at the interactive rate. */
export const ACTIVE_MS = 500;

export type Pacing = {
  /** With reduced motion, the map never moves on its own. */
  reducedMotion: boolean;
  /** Whether anyone can watch the map (`watchVisibility`). */
  watched: boolean;
  /** Frames are cheap (`LightPace`) and someone moves: the idle animation keeps the interactive rate. */
  light?: boolean;
};

/**
 * A frame's cost (CPU plus GPU ms, smoothed) under which the idle animation runs at the
 * interactive rate, and the cost over which it drops back. The gap keeps a scene near the line
 * from switching rates every second.
 */
export const LIGHT_FRAME_MS = { enter: 7, leave: 10 } as const;

/**
 * The untimed GPU can still be the slow part. When light frames come further apart than `missed`
 * ms (smoothed), the display isn't keeping the interactive rate: the idle rate returns for
 * `retry` ms before the next try, and for twice as long each time that fails too, up to `most`.
 */
export const LIGHT_FRAME_GUARD = { missed: 21, retry: 10_000, most: 240_000 } as const;

/** Whether frames costing `costMs` are light, given whether they were. */
export const lightFrames = (was: boolean, costMs: number): boolean =>
  costMs < (was ? LIGHT_FRAME_MS.leave : LIGHT_FRAME_MS.enter);

/** What a drawn frame says of the machine. */
type DrawnFrame = {
  /** The CPU's ms of a frame that draws only whoever moves; none of a whole one. */
  cpuMs?: number | undefined;
  /** The GPU's ms, where they are timed; else it is taken to cost what the CPU does. */
  gpuMs?: number | null | undefined;
  /** How long since the last frame, if both kept to the interactive rate while idle. */
  gapMs?: number | undefined;
  /** How long the display takes with what stands still (`stillCost`, smoothed). */
  stillMs: number;
};

/** Whether frames are cheap enough for the idle animation to keep the interactive rate. */
export class LightPace {
  private light = false;
  private costMs = 0;
  /** The smoothed gap between light frames. */
  private gapMs: number = ACTIVE_FRAME_MS;
  private since = 0;
  private barredUntil = -Infinity;
  private retryMs = 0;

  drew(now: number, { cpuMs, gpuMs, gapMs, stillMs }: DrawnFrame): boolean {
    const { missed, retry, most } = LIGHT_FRAME_GUARD;
    if (cpuMs !== undefined) this.costMs = smooth(this.costMs, cpuMs);
    this.gapMs = gapMs === undefined ? ACTIVE_FRAME_MS : smooth(this.gapMs, gapMs);
    if (this.gapMs > missed) {
      // It went well for a while before: a hitch, and not this machine.
      const failed = this.retryMs && now - this.since < retry;
      this.retryMs = failed ? Math.min(most, this.retryMs * 2) : retry;
      this.barredUntil = now + this.retryMs;
    }
    const light =
      now >= this.barredUntil &&
      // One picture in several is of what stands still too: a tick missed for each is seen.
      stillMs <= missed &&
      lightFrames(this.light, this.costMs + (gpuMs ?? this.costMs));
    if (light && !this.light) this.since = now;
    return (this.light = light);
  }
}

/**
 * Whether whoever goes fastest, `mps` meters a second, gets a device px on within a frame of the
 * idle rate. Else more frames would only show the same picture again.
 */
export const outpacesIdle = (mps: number, metersPerPx: number) =>
  (mps * IDLE_FRAME_MS) / 1000 >= metersPerPx;

/**
 * The interval animation keeps at `now`: interactive just after input or while frames are
 * `light`, else idle.
 */
export const frameInterval = (now: number, lastInput: number, light = false) =>
  light || now - lastInput < ACTIVE_MS ? ACTIVE_FRAME_MS : IDLE_FRAME_MS;

/**
 * Whether a frame at `now` keeps to `interval` after `anchor`, the ideal time of the last
 * drawn frame (`nextAnchor`), not its actual time.
 */
const due = (now: number, anchor: number, interval: number) =>
  now - anchor >= interval - PACING_SLACK_MS;

/** Whether what stands still is to be drawn again at `now`, when that takes `costMs`. */
export const stillDue = (now: number, drawnAt: number, costMs: number, everyMs = STILL_FRAME_MS) =>
  due(now, drawnAt, Math.min(STILL_MOST_MS, Math.max(everyMs, costMs / STILL_SHARE)));

/** A followed camera moves no faster than this share of a slow machine's time allows, ms. */
const FOLLOW_REST = 1.5,
  FOLLOW_MOST_MS = 250;
/**
 * How long a camera that follows someone waits between moves: a frame of the animation
 * (`frameInterval`), so that they never move without it. Each one redraws the whole picture,
 * `costMs`, so a slow machine waits longer, to keep some time to itself.
 */
export const followInterval = (costMs: number, frameMs: number) =>
  Math.max(frameMs, costMs > IDLE_FRAME_MS ? Math.min(FOLLOW_MOST_MS, costMs * FOLLOW_REST) : 0);
/** Whether that camera may move at `now`, after `anchor`, the ideal time of its last move (`nextAnchor`). */
export const followDue = (now: number, anchor: number, costMs: number, frameMs: number) =>
  due(now, anchor, followInterval(costMs, frameMs));

/**
 * The anchor after drawing at `now`. A frame drawn late keeps the ideal phase, so the next one
 * isn't pushed back: a 90 or 100 Hz display alternates one and two ticks and averages the cap,
 * instead of every second tick (45 or 50 fps). A frame drawn early, within the slack or for a
 * discrete change, restarts the phase at `now`, so 120 and 144 Hz draw every second tick. A
 * frame more than an interval late (after a pause) restarts it too.
 */
export function nextAnchor(now: number, anchor: number, interval: number): number {
  const ideal = anchor + interval;
  return now < ideal || now - ideal > interval ? now : ideal;
}

/**
 * Whether the animation is due a frame at `now` (ms, like `anchor` and `lastInput`): 60 fps
 * just after input or while frames are light, else 30 fps.
 */
export function animationDue(
  now: number,
  anchor: number,
  lastInput: number,
  { reducedMotion, watched, light }: Pacing,
): boolean {
  if (reducedMotion || !watched) return false;
  return due(now, anchor, frameInterval(now, lastInput, light));
}

/**
 * Whether a moved camera may draw at `now`. It keeps to the interactive rate, so a fast display
 * doesn't redraw every tick; with reduced motion, or while no one watches, it draws at once.
 */
export function cameraDue(now: number, anchor: number, { reducedMotion, watched }: Pacing) {
  return reducedMotion || !watched || due(now, anchor, ACTIVE_FRAME_MS);
}

/**
 * Whether anyone can watch `canvas`: its tab is shown and focused, and it is on screen. Calls
 * `onChange(watched)` when that changes.
 */
export function watchVisibility(canvas: HTMLCanvasElement, onChange: (watched: boolean) => void) {
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  let focused = doc.hasFocus();
  let onScreen = true;
  const watched = () => !doc.hidden && focused && onScreen;
  let last = watched();
  const update = () => {
    const now = watched();
    if (now === last) return;
    last = now;
    onChange(now);
  };
  const onFocus = () => {
    focused = true;
    update();
  };
  const onBlur = () => {
    focused = false;
    update();
  };
  doc.addEventListener('visibilitychange', update);
  win?.addEventListener('focus', onFocus);
  win?.addEventListener('blur', onBlur);
  const observer =
    typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver((entries) => {
          const entry = entries[entries.length - 1];
          if (!entry) return;
          onScreen = entry.isIntersecting;
          update();
        });
  observer?.observe(canvas);
  return {
    watched: () => last,
    detach() {
      doc.removeEventListener('visibilitychange', update);
      win?.removeEventListener('focus', onFocus);
      win?.removeEventListener('blur', onBlur);
      observer?.disconnect();
    },
  };
}

/**
 * How often the Life simulation steps. Unpaced, the worker starts its next step the moment one
 * returns and keeps a whole core busy; yet agents land on map cells, so stepping faster than
 * they cross a cell shows nothing. `base` is the shortest gap between steps from a zoom up
 * (wider views move fewer pixels a second); `rest` keeps the worker idle for at least as long
 * as its last step took; `maxMs` stays under the simulation's own clamp on a step
 * (life/config.ts `MAX_STEP_S`), so paced time is not lost.
 */
export const STEP_PACE = {
  base: [
    { minZoom: 20, ms: 40 },
    { minZoom: 19, ms: 50 },
    { minZoom: -Infinity, ms: 66 },
  ],
  rest: 2,
  maxMs: 90,
} as const;

/** The gap to keep between step requests at `zoom`, when the last step took `tookMs`. */
export function stepInterval(zoom: number, tookMs: number): number {
  const base = STEP_PACE.base.find((entry) => zoom >= entry.minZoom)!.ms;
  return Math.min(STEP_PACE.maxMs, Math.max(base, tookMs * STEP_PACE.rest));
}

/**
 * Whether a step may be asked for at `now`, the last having been asked for at `askedAt`. On a slow
 * display, frames `frameMs` apart, also when the next frame would be too late: a step can't make
 * up for more than `MAX_STEP_S`.
 */
export const stepDue = (now: number, askedAt: number, zoom: number, tookMs: number, frameMs = 0) =>
  now - askedAt >= stepInterval(zoom, tookMs) - PACING_SLACK_MS ||
  now - askedAt + frameMs > MAX_STEP_S * 1000;
