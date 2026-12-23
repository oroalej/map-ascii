// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_STEP_S } from './life/config';
import {
  ACTIVE_FRAME_MS,
  ACTIVE_MS,
  animationDue,
  cameraDue,
  followDue,
  frameInterval,
  LIGHT_FRAME_GUARD,
  LIGHT_FRAME_MS,
  LightPace,
  LIVELY_FRAME_MS,
  lightFrames,
  IDLE_FRAME_MS,
  nextAnchor,
  outpacesIdle,
  PACING_SLACK_MS,
  STEP_PACE,
  stepDue,
  stepInterval,
  STILL_FRAME_MS,
  stillCost,
  stillDue,
  watchVisibility,
} from './pacing';

it('moves a following camera with the animation, and less often where a picture is slow', () => {
  expect(followDue(1033, 1000, 17, IDLE_FRAME_MS)).toBe(true);
  expect(followDue(1017, 1000, 17, IDLE_FRAME_MS)).toBe(false);
  expect(followDue(1017, 1000, 17, ACTIVE_FRAME_MS)).toBe(true);
  expect(followDue(1100, 1000, 100, IDLE_FRAME_MS)).toBe(false);
  expect(followDue(1150, 1000, 100, IDLE_FRAME_MS)).toBe(true);
  // Never so seldom that they leave the picture.
  expect(followDue(1250, 1000, 500, IDLE_FRAME_MS)).toBe(true);
});

describe('animationDue', () => {
  const watching = { reducedMotion: false, watched: true };

  it('draws at the interactive cap just after input, then at the idle rate', () => {
    expect(animationDue(1000, 1000 - ACTIVE_FRAME_MS, 900, watching)).toBe(true);
    expect(animationDue(1000, 1000 - ACTIVE_FRAME_MS + PACING_SLACK_MS + 1, 900, watching)).toBe(
      false,
    );
    const idle = 1000 + ACTIVE_MS;
    expect(animationDue(idle, idle - 1, 1000, watching)).toBe(false);
    expect(animationDue(idle, idle - ACTIVE_FRAME_MS, 1000, watching)).toBe(false);
    expect(animationDue(idle, idle - IDLE_FRAME_MS + 1, 1000, watching)).toBe(true);
    expect(animationDue(1000, -Infinity, -Infinity, watching)).toBe(true);
  });

  /**
   * Drawn frames per second over two seconds of rAF ticks at `hz`, with ±0.8 ms of timestamp
   * jitter, and the longest gap between draws in ticks.
   */
  const pace = (hz: number, input: boolean, due: (now: number, anchor: number) => boolean) => {
    let anchor = -Infinity;
    let drawn = 0;
    let last = -1;
    let gap = 0;
    for (let tick = 0; tick < hz * 3; tick++) {
      const now = 10_000 + (tick * 1000) / hz + (tick % 3 === 0 ? 0.8 : tick % 3 === 1 ? -0.8 : 0);
      if (!due(now, anchor)) continue;
      anchor = nextAnchor(now, anchor, frameInterval(now, input ? now : -Infinity));
      if (tick >= hz) {
        drawn++;
        if (last >= hz) gap = Math.max(gap, tick - last);
      }
      last = tick;
    }
    return { fps: drawn / 2, gap };
  };

  it.each([
    [60, 30, 60, 1],
    [90, 30, 60, 2],
    [100, 33.3, 66.7, 2],
    [120, 30, 60, 2],
    [144, 31, 72, 2],
    [165, 33, 68.5, 3],
  ])('paces a %d Hz display to %d fps idle and %d fps under input', (hz, idle, active, maxGap) => {
    const quiet = pace(hz, false, (now, anchor) => animationDue(now, anchor, -Infinity, watching));
    expect(Math.abs(quiet.fps - idle)).toBeLessThanOrEqual(1);
    const busy = pace(hz, true, (now, anchor) => animationDue(now, anchor, now, watching));
    expect(Math.abs(busy.fps - active)).toBeLessThanOrEqual(1);
    // Never every tick above 60 Hz, and never more than the cap's own spacing apart.
    expect(busy.gap).toBeLessThanOrEqual(maxGap);
    const camera = pace(hz, true, (now, anchor) => cameraDue(now, anchor, watching));
    expect(camera.fps).toBe(busy.fps);
  });

  it.each([
    [60, 60],
    [90, 60],
    [100, 66.7],
    [120, 60],
  ])('moves a following camera with every frame at %d Hz', (hz, fps) => {
    const ride = pace(hz, true, (now, anchor) => followDue(now, anchor, 5, ACTIVE_FRAME_MS));
    expect(Math.abs(ride.fps - fps)).toBeLessThanOrEqual(1);
  });

  it('keeps the phase after a late frame and restarts it after an early or very late one', () => {
    expect(nextAnchor(1022, 1000, ACTIVE_FRAME_MS)).toBe(1000 + ACTIVE_FRAME_MS);
    expect(nextAnchor(1014, 1000, ACTIVE_FRAME_MS)).toBe(1014);
    expect(nextAnchor(1100, 1000, ACTIVE_FRAME_MS)).toBe(1100);
    expect(nextAnchor(500, -Infinity, IDLE_FRAME_MS)).toBe(500);
  });

  it('keeps camera redraws immediate with reduced motion or while unwatched', () => {
    expect(cameraDue(1000, 999, watching)).toBe(false);
    expect(cameraDue(1000, 999, { reducedMotion: true, watched: true })).toBe(true);
    expect(cameraDue(1000, 999, { reducedMotion: false, watched: false })).toBe(true);
    expect(cameraDue(1000, -Infinity, watching)).toBe(true);
  });

  it('never moves on its own with reduced motion, or while no one can watch', () => {
    expect(animationDue(1000, 0, 999, { reducedMotion: true, watched: true })).toBe(false);
    expect(animationDue(1000, 0, 999, { reducedMotion: false, watched: false })).toBe(false);
  });
});

it('draws what stands still less often where that takes long, but not too seldom', () => {
  const due = (costMs: number) =>
    Array.from({ length: 100 }, (_, i) => i * 10).find((at) => stillDue(at, 0, costMs));
  expect(due(0)).toBe(STILL_FRAME_MS);
  expect(due(16)).toBe(STILL_FRAME_MS);
  expect(due(80)).toBe(240);
  expect(due(5000)).toBe(500);
  // Nothing that flies waits as long, and a pause is not a cost.
  expect(stillDue(50, 0, 0, LIVELY_FRAME_MS)).toBe(true);
  expect(stillCost(60_000, 0)).toBe(500);
});

describe('watchVisibility', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is unwatched while the window is unfocused or the tab hidden', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const canvas = document.createElement('canvas');
    const changes: boolean[] = [];
    const watch = watchVisibility(canvas, (w) => changes.push(w));
    expect(watch.watched()).toBe(true);

    window.dispatchEvent(new Event('blur'));
    expect(watch.watched()).toBe(false);
    window.dispatchEvent(new Event('focus'));
    expect(watch.watched()).toBe(true);

    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(watch.watched()).toBe(false);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(changes).toEqual([false, true, false, true]);

    watch.detach();
    window.dispatchEvent(new Event('blur'));
    expect(changes).toHaveLength(4);
  });

  it('starts unwatched in a window without focus', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const watch = watchVisibility(document.createElement('canvas'), () => {});
    expect(watch.watched()).toBe(false);
    watch.detach();
  });
});

describe('light frames', () => {
  it('keeps the interactive rate while idle only when frames are cheap', () => {
    const idle = 10_000;
    expect(frameInterval(idle, 0)).toBe(IDLE_FRAME_MS);
    expect(frameInterval(idle, 0, true)).toBe(ACTIVE_FRAME_MS);
    const pacing = { reducedMotion: false, watched: true };
    expect(animationDue(idle, idle - ACTIVE_FRAME_MS, 0, { ...pacing, light: true })).toBe(true);
    expect(animationDue(idle, idle - ACTIVE_FRAME_MS, 0, pacing)).toBe(false);
  });

  it('holds its rate between the two thresholds', () => {
    const between = (LIGHT_FRAME_MS.enter + LIGHT_FRAME_MS.leave) / 2;
    expect(lightFrames(false, LIGHT_FRAME_MS.enter - 1)).toBe(true);
    expect(lightFrames(false, between)).toBe(false);
    expect(lightFrames(true, between)).toBe(true);
    expect(lightFrames(true, LIGHT_FRAME_MS.leave + 1)).toBe(false);
  });

  /** When the rate changes over a minute whose frames come `gapMs` apart while they are light. */
  const changes = (gapMs: number, stillMs = 10, cpuMs = 2) => {
    const pace = new LightPace();
    const at: number[] = [];
    let was = false;
    for (let now = 0; now < 60_000; now += was ? gapMs : IDLE_FRAME_MS) {
      const light = pace.drew(now, { cpuMs, gapMs: was ? gapMs : undefined, stillMs });
      if (light !== was) at.push(now);
      was = light;
    }
    return at;
  };

  it('stays at a rate the display keeps, and tries one it does not ever less often', () => {
    expect(changes(ACTIVE_FRAME_MS)).toEqual([0]);
    const [first, ...rest] = changes(2 * ACTIVE_FRAME_MS);
    const tries = rest.filter((_, i) => i % 2 === 1);
    expect(first).toBe(0);
    expect(tries).toHaveLength(2);
    expect(tries[0]! / 1000).toBeCloseTo(LIGHT_FRAME_GUARD.retry / 1000, 0);
    expect(tries[1]! / 1000).toBeCloseTo((3 * LIGHT_FRAME_GUARD.retry) / 1000, 0);
  });

  it('starts over with its tries after a hitch in what went well', () => {
    const pace = new LightPace();
    const hitch = (at: number) => pace.drew(at, { cpuMs: 2, gapMs: 200, stillMs: 10 });
    const after = (at: number) => pace.drew(at, { cpuMs: 2, stillMs: 10 });
    for (const at of [0, 100_000, 200_000]) {
      expect(after(at)).toBe(true);
      expect(hitch(at + 50_000)).toBe(false);
      expect(after(at + 50_000 + LIGHT_FRAME_GUARD.retry)).toBe(true);
    }
  });

  it('is out where what stands still misses a tick, or whoever moves costs too much', () => {
    expect(changes(ACTIVE_FRAME_MS, 2 * ACTIVE_FRAME_MS)).toEqual([]);
    expect(changes(ACTIVE_FRAME_MS, 10, LIGHT_FRAME_MS.leave)).toEqual([]);
    expect(new LightPace().drew(0, { cpuMs: 2, gpuMs: 12, stillMs: 10 })).toBe(false);
  });

  it('shows only for whoever gets a px on between two idle frames', () => {
    expect(outpacesIdle(8, 0.1)).toBe(true);
    expect(outpacesIdle(1.2, 0.1)).toBe(false);
    expect(outpacesIdle(0, 0.1)).toBe(false);
  });
});

describe('step pacing', () => {
  it('does not wait for a frame that comes too late for a step to make up for', () => {
    // 60 ms apart: at the second frame it would be 120 ms, of which a step takes 100.
    expect(stepDue(60, 0, 17, 5)).toBe(false);
    expect(stepDue(60, 0, 17, 5, 60)).toBe(true);
    expect(stepDue(33, 0, 17, 5, 33)).toBe(false);
  });

  it('steps less often on wider views, where agents cross fewer pixels a second', () => {
    expect(stepInterval(20.5, 0)).toBe(40);
    expect(stepInterval(19.2, 0)).toBe(50);
    expect(stepInterval(18, 0)).toBe(66);
    expect(stepInterval(15, 0)).toBe(66);
  });
  it('rests for as long as the last step took, under the simulation clamp', () => {
    expect(stepInterval(20.5, 10)).toBe(40);
    expect(stepInterval(20.5, 30)).toBe(60);
    expect(stepInterval(18, 40)).toBe(80);
    expect(stepInterval(18, 70)).toBe(STEP_PACE.maxMs);
    // Paced time is never lost: the longest gap stays within one simulated step.
    expect(STEP_PACE.maxMs).toBeLessThan(MAX_STEP_S * 1000);
  });
  it('is due once the gap has passed, give or take a frame of jitter', () => {
    expect(stepDue(1000, -Infinity, 18, 0)).toBe(true);
    expect(stepDue(1040, 1000, 18, 0)).toBe(false);
    expect(stepDue(1066 - PACING_SLACK_MS, 1000, 18, 0)).toBe(true);
    expect(stepDue(1066, 1000, 18, 45)).toBe(false);
    expect(stepDue(1090, 1000, 18, 45)).toBe(true);
  });
});
