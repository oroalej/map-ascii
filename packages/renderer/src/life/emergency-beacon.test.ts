import { expect, it } from 'vitest';
import { beaconPhase, emergencyBeacon, type EmergencyState } from './emergency';
import { LifeInspection } from './inspection';
import type { VisibleAgent } from './simulate';

const truck: VisibleAgent = { kind: 'vehicle', vehicle: 'firetruck', lng: 0, lat: 0, flap: 0 };

it('treats red as active and freezes the inspection clock without a resume phase jump', () => {
  const state: EmergencyState = {
    id: 'run',
    kind: 'fire',
    phase: 'onscene',
    lights: true,
    baseSpeedMps: 8,
    remaining: 20,
    offscreen: 0,
    run: 1,
  };
  expect(emergencyBeacon(state, 0, 0)?.colors[0]).toBe(0);
  expect(emergencyBeacon({ ...state, lights: false }, 0, 0)).toBeUndefined();
  expect(beaconPhase(0, 0.25)).toBe(1);
  expect(beaconPhase(0, 0.5)).toBe(0);
  const inspection = new LifeInspection(),
    owner = {};
  inspection.begin(0.1);
  const visible = inspection.present(owner, truck);
  inspection.finish([visible]);
  inspection.select({ id: visible.inspectionId!, revision: 1, time: 0.1 }, 0.1);
  const phase = beaconPhase(17, inspection.clock(owner, 0.1));
  expect(beaconPhase(17, inspection.clock(owner, 1.2))).toBe(phase);
  inspection.select({ id: null, revision: 2, time: 1.2 }, 1.2);
  expect(beaconPhase(17, inspection.clock(owner, 1.2))).toBe(phase);
});
