import { expect, it } from 'vitest';
import { activityLevels } from './config';
import { emergencyParked, isUrgent } from './emergency';
import { SERVICE } from './service-vehicles';
import { at, grid, round, serviceTown } from './testing/service';

const VIEW = [120, 120, 480, 480] as const;
const sent = (siren: boolean) => {
  const t = serviceTown(grid(60, 540, 120), VIEW);
  const order = {
    ...round('a', [{ at: at([240, 304]), seconds: Infinity }]),
    craft: 'police' as const,
    ...(siren && { siren: true as const }),
  };
  return { t, run: t.world.service.send(order) };
};
const drawn = ({ t }: ReturnType<typeof sent>) =>
  t.world.visible(18, activityLevels(1), at([300, 300])).find((a) => a.vehicle === 'police')!;

it('comes fast with its siren on, stands with only the lights on, and drives off without them', () => {
  const one = sent(true),
    { t, run } = one;
  t.until(() => !!run.mover, 5);
  expect(isUrgent(run.mover!)).toBe(true);
  expect(emergencyParked(run.mover!)).toBe(false);
  let fastest = 0;
  const lights = new Set<unknown>();
  const time = t.until(
    () => run.standing !== undefined,
    200,
    0.05,
    () => {
      fastest = Math.max(fastest, (run.mover!.v ?? 0) / run.life!.perMeter);
      lights.add(drawn(one)?.beacon?.half);
    },
  );
  expect(fastest).toBeGreaterThan(SERVICE.urgent.pace[0] - 1);
  expect([...lights]).toEqual(expect.arrayContaining([0, 1]));
  t.until(() => run.standing! > 5, 10);
  // Nobody has to make way for it any more, but go round it.
  expect([isUrgent(run.mover!), emergencyParked(run.mover!)]).toEqual([false, true]);
  expect(drawn(one)).toMatchObject({ parked: true, beacon: { colors: [0, 1] } });

  const quiet = sent(false);
  expect(quiet.t.until(() => quiet.run.standing !== undefined, 200)).toBeGreaterThan(time * 1.3);
  expect(isUrgent(quiet.run.mover!)).toBe(false);

  t.world.service.release('a');
  t.until(() => run.made === 1, 5);
  t.step();
  expect([isUrgent(run.mover!), emergencyParked(run.mover!)]).toEqual([false, false]);
  expect(drawn(one).beacon).toBeUndefined();
  let slow = 0;
  t.until(
    () => !!run.over,
    200,
    0.05,
    () => {
      if (run.mover) slow = Math.max(slow, (run.mover.v ?? 0) / run.life!.perMeter);
    },
  );
  expect(run.over).toBe('done');
  expect(slow).toBeLessThan(SERVICE.pace[1] + 0.1);
});

it('gets past a car that drives the same way, which pulls aside, and not once it stands', () => {
  const { t, run } = sent(true);
  t.until(() => !!run.mover, 5);
  t.until(() => (run.mover!.v ?? 0) > 3 * run.life!.perMeter, 60);
  const { life, mover } = run as Required<typeof run>;
  const along = life.alongLine(mover) / life.perMeter + 14 * mover.dir;
  const car = t.car(mover.line, along, mover.dir, 5);
  let aside = 0;
  t.until(
    () => run.standing !== undefined,
    200,
    0.05,
    () => {
      aside = Math.max(aside, car.roadShift ?? 0);
    },
  );
  expect(aside).toBeGreaterThan(0.3);
});

it('stays in line behind it where the street has no room for a third one', () => {
  const t = serviceTown(grid(60, 540, 120, 6), VIEW),
    run = t.world.service.send({
      ...round('a', [{ at: at([240, 304]), seconds: Infinity }]),
      ...{ craft: 'police', siren: true },
    });
  t.until(() => !!run.mover, 5);
  t.until(() => (run.mover!.v ?? 0) > 3 * run.life!.perMeter, 60);
  const { life, mover } = run as Required<typeof run>;
  const along = life.alongLine(mover) / life.perMeter + 14 * mover.dir,
    { line } = mover;
  const lane = life['offsetOf'](mover),
    car = t.car(line, along, mover.dir, 5);
  let off = 0;
  t.until(
    () => mover.line !== line || car.line !== line || run.standing !== undefined,
    60,
    0.05,
    () => (off = Math.max(off, Math.abs(life['offsetOf'](mover) - lane))),
  );
  expect(off).toBeLessThan(0.4);
});
