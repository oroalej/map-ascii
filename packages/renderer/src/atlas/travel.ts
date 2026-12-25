import type { CameraState } from '@atlas/shared';
import { clampCamera } from '../camera';
import { type Flight, startFlight, stepFlight } from '../flight';
import { FOLLOW, Ride } from '../follow';
import type { VisibleAgent } from '../life/simulate';
import { cameraDue, followDue, followInterval, frameInterval, nextAnchor } from '../pacing';
import { clearTaps } from './clicks';
import { dropHold } from './holds';
import { easeLife, posed } from './people';
import { clearHover, clearLifePointer } from './pointer';
import { type AtlasState, lifeRunning } from './state';
import type { FlyOptions } from './types';
import { cssSize, sameCamera } from './view';

/** How the camera moves: input, flights, and rides along with someone. */
export class TravelState {
  // Flights (SPEC.md §3 "Fly-to").
  flight: Flight | null = null;

  // Following someone (SPEC.md §3 "Following").
  ride: Ride | null = null;

  /**
   * When the camera last looked for them, and ideally would have (pacing.ts `nextAnchor`); when it
   * may move again, last moved, and was last reported.
   */
  rideAt = 0;
  rideAnchor = 0;
  rideHeldUntil = 0;
  rideMovedAt = -Infinity;
  rideReportedAt = -Infinity;

  /** Whether a slow machine draws this frame without having moved it. */
  rideWaits = false;

  /** How far a drag has pulled since the ride or the last pull, CSS px. */
  pull = { x: 0, y: 0, at: -Infinity };

  /** Input moved the camera since the last frame: `camerachange` goes out once, from `frame`. */
  cameraMoved = false;
}

export const endRide = (atlas: AtlasState, reason: 'stopped' | 'lost' = 'stopped') => {
  if (!atlas.travel.ride) return;
  atlas.travel.ride = null;
  atlas.drawDirty = true;
  atlas.emit('camerachange', { ...atlas.camera });
  atlas.emit('followchange', { label: null, reason });
};

export const startRide = (atlas: AtlasState, agent: VisibleAgent) => {
  const { travel } = atlas;
  if (travel.ride?.is(agent)) return;
  travel.ride = new Ride(
    agent,
    atlas.people.drawnLife?.generation,
    atlas.camera,
    atlas.limits.maxZoom,
  );
  travel.rideAt = travel.rideAnchor = performance.now();
  travel.pull = { x: 0, y: 0, at: -Infinity };
  // Whoever the mouse is on is held still: nobody is during a ride. And nothing under it lights
  // up, as the map slides away beneath.
  clearLifePointer(atlas);
  clearHover(atlas);
  atlas.drawDirty = true;
  atlas.emit('followchange', { label: travel.ride.label });
};

/**
 * Move the camera with them. Not as input, so Auto quality may still change its tier; and a slow
 * machine moves it less often than it draws (pacing.ts `followInterval`).
 */
export const advanceRide = (atlas: AtlasState, now: number) => {
  const { travel, holds, pace } = atlas;
  travel.rideWaits = false;
  if (!travel.ride) return;
  if (!lifeRunning(atlas) || holds.hold?.busy || holds.hand?.full) {
    travel.rideAt = travel.rideAnchor = now;
    return;
  }
  if (now < travel.rideHeldUntil) return;
  const frameEvery = frameInterval(now, atlas.lastInput, pace.framesLight);
  travel.rideWaits = !followDue(now, travel.rideAnchor, pace.stillCostMs, frameEvery);
  if (
    travel.rideWaits ||
    !cameraDue(now, pace.frameAnchor, { reducedMotion: atlas.reducedMotion, watched: true })
  )
    return;
  const dt = Math.max(0, now - travel.rideAt) / 1000;
  travel.rideAt = now;
  travel.rideAnchor = nextAnchor(
    now,
    travel.rideAnchor,
    followInterval(pace.stillCostMs, frameEvery),
  );
  // Where they are drawn next, so they stand still in the middle.
  easeLife(atlas);
  const { agents, view: seen } = posed(atlas);
  if (!travel.ride.see(agents, seen?.generation, dt)) {
    endRide(atlas, 'lost');
    return;
  }
  const next = clampCamera(
    travel.ride.step(atlas.camera, dt, atlas.dpr || 1),
    atlas.limits,
    cssSize(atlas),
  );
  if (!sameCamera(next, atlas.camera)) {
    atlas.camera = next;
    atlas.cellDirty = true;
    atlas.cameraPending = true;
    travel.rideMovedAt = now;
  }
  if (
    travel.rideMovedAt > travel.rideReportedAt &&
    now - travel.rideReportedAt >= FOLLOW.reportMs
  ) {
    travel.rideReportedAt = now;
    atlas.emit('camerachange', { ...atlas.camera });
  }
};

export const flyTo = (atlas: AtlasState, target: Partial<CameraState>, opts: FlyOptions = {}) => {
  endRide(atlas);
  dropHold(atlas);
  clearTaps(atlas);
  clearLifePointer(atlas);
  const now = performance.now();
  atlas.travel.flight = startFlight(atlas.camera, target, atlas.limits, cssSize(atlas), {
    reducedMotion: atlas.reducedMotion,
    duration: opts.duration,
    now,
  });
  atlas.lastInput = now;
};

export const advanceFlight = (atlas: AtlasState, now: number) => {
  const { travel } = atlas;
  if (!travel.flight) return;
  const step = stepFlight(travel.flight, now, atlas.limits, cssSize(atlas));
  atlas.camera = step.camera;
  atlas.cellDirty = true;
  atlas.cameraPending = true;
  atlas.lastInput = now;
  atlas.emit('camerachange', { ...atlas.camera });
  if (step.done) {
    travel.flight = null;
    atlas.emit('flyend', { ...atlas.camera });
  }
};

/** Move the camera; input (`batched`) tells of it once a frame, however many events came. */
export const applyCamera = (atlas: AtlasState, next: CameraState, batched = false) => {
  clearTaps(atlas);
  clearLifePointer(atlas);
  atlas.bubbles.speech.clear();
  atlas.bubbles.emoji.clear();
  atlas.camera = clampCamera(next, atlas.limits, atlas.dpr > 0 ? cssSize(atlas) : undefined);
  atlas.cellDirty = true;
  atlas.cameraPending = true;
  atlas.lastInput = performance.now();
  if (batched) atlas.travel.cameraMoved = true;
  else atlas.emit('camerachange', { ...atlas.camera });
};

/** Input takes over from any flight. */
export const byUser =
  <A extends unknown[]>(atlas: AtlasState, action: (...args: A) => void) =>
  (...args: A) => {
    atlas.travel.flight = null;
    action(...args);
    atlas.emit('input', { ...atlas.camera });
  };
