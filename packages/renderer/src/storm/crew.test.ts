import { localMetricProjection } from '@atlas/shared';
import { expect, it } from 'vitest';
import { project } from '../camera';
import { LampState, lightByte } from '../life/lights';
import { BOOM } from '../life/line-repair';
import type { VisibleAgent } from '../life/simulate';
import { BEACON, packBeacon } from '../power/beacon';
import { BEACON_LIGHT } from '../power/mark';
import type { Outage } from '../power/outage';
import { CREW, CrewLight } from './crew';
import type { Pen } from '../touch/touches';
import type { SightScene } from './sights';

const POLE = [123, 13] as const;
const { from } = localMetricProjection(POLE);
const truck = (east: number): VisibleAgent =>
  ({ kind: 'vehicle', vehicle: 'linetruck', flap: 0, lng: from([east, 0])[0], lat: 13, ahead: from([east + 1, 0]), cones: [false, false] }); // prettier-ignore
const outageOf = () => ({ id: 1, since: 0, fault: { at: POLE, since: 0 } }) as unknown as Outage;
const step = (outage: Outage | undefined, agents: VisibleAgent[], time = 0, zoom = 19) =>
  new CrewLight().step({ time, outage, agents, camera: { zoom } } as unknown as SightScene);

it('turns on the crew’s truck near the pole, and nowhere else', () => {
  const outage = outageOf();
  expect(step(outage, [truck(30)])).toHaveLength(1);
  expect(outage.beacon!.at[0]).toBeCloseTo(from([30 + BOOM.lamp, 0])[0], 8);
  expect(step(outage, [])).toEqual([]);
  expect(outage.beacon).toBeUndefined();
  expect(step(outage, [truck(400)])).toEqual([]);
  // One that is still on its way home from another line doesn't count.
  expect(step(outage, [truck(400), truck(30)])).toHaveLength(1);
  expect(outage.beacon!.at[0]).toBeCloseTo(from([30 + BOOM.lamp, 0])[0], 8);
  // Nor do those that are only on a round, or stand in their yard.
  const { cones: _, ...other } = truck(10);
  expect(step(outage, [other, truck(30)])).toHaveLength(1);
  expect(outage.beacon!.at[0]).toBeCloseTo(from([30 + BOOM.lamp, 0])[0], 8);
  expect(step(outage, [other])).toEqual([]);
  expect(step(outage, [truck(30)], 0, 17)).toEqual([]);
  expect(step(undefined, [truck(30)])).toEqual([]);
});

it('lights a place no more than twice a second as its beams go round', () => {
  const outage = outageOf();
  const scale = 1 / (project(...from([1, 0]), 0)[0] - project(...POLE, 0)[0]);
  const [x, y] = project(...POLE, 0);
  // A meter to a cell, the truck in the middle.
  const grid = { cols: 41, rows: 41, world: [scale, scale, x * scale - 20.5, y * scale - 20.5] as const }; // prettier-ignore
  /** How bright it is `east` m of it. */
  const lit = (time: number, east = 6) => {
    step(outage, [truck(-BOOM.lamp)], time);
    const texels = new Uint8Array(41 * 41 * 4);
    packBeacon(texels, grid, outage.beacon!);
    const at = (20 * 41 + 20 + east) * 4;
    if (texels[at]) expect(texels[at + 1]).toBe(lightByte(LampState.beam, BEACON_LIGHT.seed));
    return texels[at]!;
  };
  const seen = Array.from({ length: 200 }, (_, i) => lit(i / 20) > 40);
  const rises = seen.filter((on, i) => i && on && !seen[i - 1]).length;
  expect(rises).toBeGreaterThan(5);
  expect(rises / 10).toBeLessThanOrEqual(2);
  expect(lit(0)).toBeGreaterThan(lit(0, 12));
  expect(lit(0, BEACON.reach + 1)).toBe(0);
});

it('draws its beams on the ground, by day only right beside the truck', () => {
  const marks = (night: number, time: number) => {
    const out: (readonly [number, number])[] = [];
    const mark = (_: string, across: number, down: number) => out.push([across * 0.55, down * 1.1]);
    step(outageOf(), [truck(30)], time)[0]!.draw!({ wide: 0.55, tall: 1.1, night, mark } as unknown as Pen); // prettier-ignore
    return out;
  };
  const day = marks(0, 0).map((at) => Math.hypot(...at));
  expect(day.length).toBeGreaterThan(2);
  expect(Math.max(...day)).toBeLessThan(CREW.beam.day);
  const [first, later] = [marks(1, 0), marks(1, 1 / CREW.turns / 4)];
  // To the east and the west at first, and a quarter of a turn later to the north and the south.
  expect(first.length).toBeGreaterThan(20);
  for (const [east, south] of first) expect(Math.abs(east)).toBeGreaterThan(Math.abs(south));
  for (const [east, south] of later) expect(Math.abs(south)).toBeGreaterThan(Math.abs(east));
  expect(first.some(([east]) => east < 0) && first.some(([east]) => east > 0)).toBe(true);
});
