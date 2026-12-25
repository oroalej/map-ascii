// @vitest-environment node
import type { SoundingAgent } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { crowds, loopLevels } from './mix';
import { Passing } from './passing';
import { scene } from './scene.test-utils';

const METER = 1 / 111_200;
const TICK = 0.25;
const car = (x: number, id = 1, vehicle: 'car' | 'ambulance' = 'car') =>
  ({
    ...{ kind: 'vehicle', vehicle, inspectionId: id, lng: x * METER, lat: 4 * METER },
    ...(vehicle === 'ambulance' && { beacon: true }),
  }) as unknown as SoundingAgent;

/** The pitch it is heard at on its way from the left to the right, at so many m/s. */
function drive(speed: number, over: Parameters<typeof scene>[0] = {}, vehicle?: 'ambulance') {
  const passing = new Passing();
  const out: { x: number; pitch: number }[] = [];
  for (let i = 0, x = -80; x <= 80; i++, x += speed * TICK) {
    const s = scene({ ...over, agents: [car(x, 1, vehicle)] });
    const heard = crowds(s);
    const pitches = passing.step(s, i * TICK, heard.values());
    const level = loopLevels(s, {}, heard, 0, 0, undefined, pitches).get(vehicle ? 'siren' : 'car');
    if (level) out.push({ x, pitch: level.pitch! });
  }
  return out;
}
const at = (run: ReturnType<typeof drive>, x: number) =>
  run.reduce((best, one) => (Math.abs(one.x - x) < Math.abs(best.x - x) ? one : best)).pitch;

it.each([undefined, 'ambulance'] as const)(
  'rises as it comes close and falls as it leaves (%s)',
  (vehicle) => {
    const run = drive(10, {}, vehicle);
    expect(at(run, -20)).toBeGreaterThan(1.04);
    expect(at(run, -20)).toBeGreaterThan(at(run, -60));
    expect(at(run, 20)).toBeLessThan(0.96);
    // It glides down as it goes by, and never by more than an ear believes.
    const steps = run.slice(1).map(({ pitch }, i) => Math.abs(pitch - run[i]!.pitch));
    expect(Math.max(...steps)).toBeLessThan(0.08);
    for (const { pitch } of run) expect(Math.abs(pitch - 1)).toBeLessThanOrEqual(0.09);
  },
);

it('shifts a fast one more than a slow one, and leaves alone what stands still or leaps', () => {
  expect(at(drive(12), -20)).toBeGreaterThan(at(drive(4), -20));
  const passing = new Passing();
  const look = (x: number, now: number, lng = 0) => {
    const s = scene({ agents: [car(x)] });
    const [west, south, east, north] = s.bounds;
    s.bounds = [west + lng * METER, south, east + lng * METER, north];
    return passing.step(s, now, crowds(s).values()).get(1);
  };
  expect(look(-20, 0)).toBe(1);
  // The map moves under the visitor.
  expect(look(-20, 0.25, 15)).toBe(1);
  // It is put on another street.
  expect(look(25, 0.5)).toBe(1);
  // A second look at the same moment tells nothing new.
  expect(look(25, 0.5)).toBe(1);
});

it('has no pitch in a time-lapse', () => {
  for (const { pitch } of drive(20, { replay: true })) expect(pitch).toBe(1);
});
