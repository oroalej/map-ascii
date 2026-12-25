import { describe, expect, it } from 'vitest';
import type { CameraState } from '@atlas/shared';
import { project, unproject } from './camera';
import { FOLLOW, followable, Ride } from './follow';
import type { VisibleAgent } from './life/simulate';

const camera: CameraState = { lng: 0, lat: 0, zoom: 20 };
/** Someone so many pixels right of the middle at zoom 20. */
const jeepney = (px: number, over: Partial<VisibleAgent> = {}): VisibleAgent => {
  const [x, y] = project(0, 0, 20);
  const [lng, lat] = unproject(x + px, y, 20);
  return { kind: 'vehicle', vehicle: 'jeepney', lng, lat, flap: 0, inspectionId: 7, ...over };
};
const behind = (at: CameraState, agent: VisibleAgent) =>
  project(agent.lng, 0, at.zoom)[0] - project(at.lng, 0, at.zoom)[0];

describe('followable', () => {
  it('takes whoever has a name and an identity, and is not parked', () => {
    expect(followable(jeepney(0))).toBe(true);
    expect(followable(jeepney(0, { kind: 'person', vehicle: undefined }))).toBe(true);
    expect(followable(jeepney(0, { parked: true }))).toBe(false);
    expect(followable(jeepney(0, { inspectionId: undefined }))).toBe(false);
    expect(followable(jeepney(0, { prop: 'ball' }))).toBe(false);
    const works = { kind: 'pit', length: 3, width: 2 } as const;
    expect(followable(jeepney(0, { prop: 'works', works }))).toBe(false);
  });
});

describe('Ride', () => {
  it('glides to them and keeps up without overshooting, at any frame rate', () => {
    for (const dt of [1 / 60, 1 / 30, 0.25]) {
      const ride = new Ride(jeepney(300), 1, camera, 21);
      let at = camera;
      for (let t = 0; t < 3; t += dt) {
        ride.see([jeepney(300)], 1, dt);
        at = ride.step(at, dt, 1);
        expect(behind(at, jeepney(300))).toBeGreaterThan(-1);
      }
      expect(Math.abs(behind(at, jeepney(300)))).toBeLessThan(1.01);
      let t = 0;
      for (; t < 4; t += dt) {
        ride.see([jeepney(300 + 70 * t)], 1, dt);
        at = ride.step(at, dt, 1);
      }
      // About 70 px a second: a jeepney in town. It stays close to the middle.
      expect(Math.abs(behind(at, jeepney(300 + 70 * (t - dt))))).toBeLessThan(
        70 * FOLLOW.smoothS + 2,
      );
    }
  });

  it('keeps whoever goes evenly in the same place, however uneven the frames are', () => {
    const ride = new Ride(jeepney(0), 1, camera, 21);
    let at = camera,
      t = 0;
    const seen: number[] = [];
    for (let i = 0; i < 300; i++) {
      const dt = [1 / 60, 1 / 30, 1 / 60, 1 / 20][i % 4]!;
      t += dt;
      const whom = jeepney(5 * t);
      ride.see([whom], 1, dt);
      at = ride.step(at, dt, 1);
      if (i > 150) seen.push(behind(at, whom));
    }
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.01);
  });

  it('leaves the camera alone while they stand still', () => {
    const ride = new Ride(jeepney(0), 1, camera, 21);
    expect(ride.see([jeepney(0.5)], 1, 1)).toBe(true);
    expect(ride.step(camera, 1, 1)).toBe(camera);
  });

  it('comes closer from afar, keeps a closer zoom, and lets the visitor choose', () => {
    const run = (zoom: number, more?: (ride: Ride) => void, whom = jeepney(0)) => {
      const ride = new Ride(whom, 1, { ...camera, zoom }, 21);
      let at: CameraState = { ...camera, zoom };
      for (let i = 0; i < 90; i++) {
        if (i === 5) more?.(ride);
        at = ride.step(at, 1 / 30, 1);
      }
      return at.zoom;
    };
    expect(run(17)).toBe(FOLLOW.zoom);
    expect(run(20.4)).toBe(20.4);
    // A flock ends with its tiles, which a closer zoom would change.
    expect(run(15.5, undefined, jeepney(0, { kind: 'bird', vehicle: undefined }))).toBe(15.5);
    expect(run(17, (ride) => ride.keepZoom())).toBeLessThan(18);
  });

  it('stays with the same part of what shares an identity', () => {
    const train = [jeepney(0), jeepney(200), jeepney(400)];
    const ride = new Ride(train[1]!, 1, camera, 21);
    const moved = [jeepney(410), jeepney(210), jeepney(10)];
    ride.see([jeepney(205), jeepney(405), jeepney(5)], 1, 0.1);
    expect(ride.find(moved)?.agent).toBe(moved[1]);
    expect(ride.find([])).toBeUndefined();
  });

  it('goes by what a vehicle is, not by what it was up to when it was clicked', () => {
    const label = (over: Partial<VisibleAgent>) => new Ride(jeepney(0, over), 1, camera, 21).label;
    expect(label({ vehicle: 'car', fieldLabel: 'Car backing out (simulated)' })).toBe(
      'Car (simulated)',
    );
    const fieldLabel = 'Parking attendant (simulated)';
    expect(label({ kind: 'person', vehicle: undefined, fieldLabel })).toBe(fieldLabel);
  });

  it('waits a little for someone who is missing, and not at all for another world', () => {
    const ride = new Ride(jeepney(0), 1, camera, 21);
    expect(ride.see([], 1, FOLLOW.missingS - 0.1)).toBe(true);
    expect(ride.see([jeepney(5)], 1, 0.1)).toBe(true);
    expect(ride.see([], 1, FOLLOW.missingS - 0.1)).toBe(true);
    expect(ride.see([jeepney(5, { inspectionId: 8 })], 1, 0.2)).toBe(false);
    expect(ride.see([jeepney(5)], 2, 0)).toBe(false);
  });
});
