// @vitest-environment node
import type { SoundingAgent } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { calls, loopLevels } from './mix';
import { scene } from './scene.test-utils';
import { Standstill } from './standstill';

const METER = 1 / 111_200;
const LOOK = 0.25;
const vehicle = (
  id: number,
  east: number,
  of: SoundingAgent['vehicle'] = 'jeepney',
): SoundingAgent => ({
  ...{ kind: 'vehicle', vehicle: of, inspectionId: id, lng: east * METER, lat: 0 },
});
/** Four looks a second at whoever is there, from 0 to `until` s. */
function watch(
  agents: (t: number) => SoundingAgent[],
  until: number,
  standstill = new Standstill(),
) {
  for (let t = 0; t <= until; t += LOOK) standstill.step(scene({ agents: agents(t) }), t);
  const s = scene({ agents: agents(until) });
  return {
    standstill,
    engine: (name: 'diesel' | 'motorcycle') => loopLevels(s, { standstill }).get(name)?.gain ?? 0,
    horns: () => calls(s, { standstill }).find(({ name }) => name === 'jeepHorn')?.perMinute ?? 0,
  };
}
const stands = () => [vehicle(1, 0)];

it('hears an engine in full as it drives, and less and less of one that stands', () => {
  const drives = watch((t) => [vehicle(1, 8 * (t - 10))], 10).engine('diesel');
  expect(drives).toBeCloseTo(loopLevels(scene({ agents: stands() })).get('diesel')!.gain, 3);
  const [soon, later, long] = [1, 10, 60].map((t) => watch(stands, t).engine('diesel'));
  expect(soon).toBeLessThan(0.6 * drives);
  expect(later).toBeLessThan(0.8 * soon!);
  expect(long).toBeLessThan(0.25 * drives);
  expect(long).toBeGreaterThan(0);
  // Whoever creeps along in the queue is little more than idling.
  const creeps = watch((t) => [vehicle(1, 0.8 * (t - 10))], 10).engine('diesel');
  expect(creeps).toBeGreaterThan(soon!);
  expect(creeps).toBeLessThan(0.75 * drives);
});

it('hears the motorcycles pull away first, over the engines that still wait', () => {
  const at = 30;
  const queue = (t: number) => [
    vehicle(1, -4),
    vehicle(2, 0, 'motorcycle'),
    vehicle(3, 2, 'car'),
    ...(t > at ? [vehicle(4, 4 * (t - at) ** 1.5, 'motorcycle')] : [vehicle(4, 0, 'motorcycle')]),
  ];
  const [waits, goes] = [watch(queue, at), watch(queue, at + 2)];
  expect(goes.engine('motorcycle')).toBeGreaterThan(2.5 * waits.engine('motorcycle'));
  expect(goes.engine('motorcycle')).toBeGreaterThan(2 * goes.engine('diesel'));
});

it('has no horns of their own from those who stand, but for the drivers who are seen to honk', () => {
  const queue = (speed: number) => (t: number) =>
    Array.from({ length: 20 }, (_, i) => vehicle(i, 5 * i - 50 + speed * (t - 30)));
  const [drive, stand] = [watch(queue(6), 30).horns(), watch(queue(0), 30).horns()];
  expect(drive).toBeGreaterThan(1);
  expect(stand).toBeLessThan(0.1 * drive);
});

it('lets a horn be heard every ten seconds, and more and more seldom in a jam that lasts', () => {
  const honked = (agents: (t: number) => SoundingAgent[], until: number) => {
    const standstill = new Standstill();
    const times: number[] = [];
    for (let t = 0; t <= until; t += LOOK) {
      standstill.step(scene({ agents: agents(t) }), t);
      if (standstill.honks(t)) times.push(t);
    }
    return times;
  };
  const jam = () => Array.from({ length: 8 }, (_, i) => vehicle(i, 5 * i - 20));
  expect(honked(stands, 60)).toEqual([0, 10, 20, 30, 40, 50, 60]);
  const times = honked(jam, 600);
  const gaps = times.slice(1).map((time, i) => time - times[i]!);
  expect(gaps.slice(0, 2)).toEqual([10, 10]);
  expect(gaps.at(-1)).toBe(30);
  expect(times.length).toBeLessThan(600 / 25);
  // It is over once they have driven off for a while.
  const eased = honked((t) => (t < 300 ? jam() : []), 600);
  expect(eased.at(-1)! - eased.at(-2)!).toBe(10);
});

it('knows nothing of whoever it hasn’t watched, nor of a carabao, which goes as quietly', () => {
  const standstill = new Standstill();
  const look = (t: number, ...agents: SoundingAgent[]) => standstill.step(scene({ agents }), t);
  look(0, vehicle(1, 0));
  expect(standstill.drives(vehicle(1, 0))).toBe(1);
  look(0.25, vehicle(1, 0));
  expect(standstill.drives(vehicle(1, 0))).toBeLessThan(0.25);
  // Nobody looked at the map in between.
  look(5, vehicle(1, 0), vehicle(2, 0, 'carabao'));
  look(5, vehicle(1, 0));
  expect(standstill.drives(vehicle(1, 0))).toBe(1);
  look(5.25, vehicle(1, 40), vehicle(2, 0, 'carabao'));
  expect(standstill.drives(vehicle(1, 40))).toBe(1);
  expect(standstill.drives(vehicle(2, 0, 'carabao'))).toBe(1);
  expect(standstill.drives({ ...vehicle(1, 40), inspectionId: undefined })).toBe(1);
});
