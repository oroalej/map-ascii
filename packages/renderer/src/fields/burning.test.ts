import { describe, expect, it } from 'vitest';
import { BURN, burnClock, burnsAt, burningOn, burnLook, burnsLate, fieldFire, flareOf, heatAfter, heatFound, lineIn, linesOn, strawOf } from './burning'; // prettier-ignore
import { Look, plotLook, type Farm } from './farms';
import { Front } from './fronts';
import { farmsOn, farmWith, ground } from './testing';
import { lookAt } from './under';

const HOURS = [19, 23] as const;
const farms = farmsOn();
const all = Array.from({ length: 40 }, (_, i) => farmWith('burn', i, farms));
const farm = all.find((each) => burnsLate(each) && strawOf(each).length > 2)!;
const night = (hour: number, time = 1000) => ({ time, minutes: hour * 60 });

describe('the clock of a fire', () => {
  it('runs on most of the farms that burn their straw, and only in the hours', () => {
    const late = all.filter(burnsLate).length / all.length;
    expect(late).toBeGreaterThan(BURN.share - 0.2);
    expect(late).toBeLessThan(1);
    expect(burnClock(farm, night(20), HOURS)).toBeGreaterThan(1000);
    expect(burnClock(farm, night(18), HOURS)).toBeUndefined();
    expect(burnClock(farm, night(23.5), HOURS)).toBeUndefined();
    expect(burnClock(farm, night(20), undefined)).toBeUndefined();
    expect(burnClock(farm, { time: undefined, minutes: 1200 }, HOURS)).toBeUndefined();
    expect(burnClock({ ...farm, job: 'plow' }, night(20), HOURS)).toBeUndefined();
  });
  it('begins with the evening where the city’s own clock runs, and stays as it was after it', () => {
    const midnight = 5000;
    const at = (hour: number) => burnClock(farm, { time: midnight + hour * 3600, minutes: hour * 60, midnight }, HOURS)!; // prettier-ignore
    expect(at(19)).toBeLessThanOrEqual(0);
    expect(at(19)).toBeGreaterThan(-BURN.lag);
    expect(at(21) - at(20)).toBeCloseTo(3600);
    expect(at(23.8)).toBe(at(23));
    // Black until the morning, and then it has never been.
    expect(at(3)).toBe(at(23));
    expect(at(8)).toBeUndefined();
  });
});

describe('a line of fire', () => {
  const during = (turn: number, done: number) => burningOn(farm, (turn + done) * BURN.seconds)!;

  it('leaves one plot after another black behind it', () => {
    const [first, second, third] = strawOf(farm) as [Farm['plots'][number], Farm['plots'][number], Farm['plots'][number]]; // prettier-ignore
    const burning = during(1, 0.5);
    expect(burning).toMatchObject({ turn: 1 });
    expect(burnLook(first, burning)).toMatchObject({ after: Look.burnt, done: 1 });
    expect(burnLook(second, burning)).toMatchObject({ front: Front.lanes, done: 0.5 });
    expect(burnLook(third, burning)).toMatchObject({ before: Look.stubble, done: 0 });
    const { at, way, half } = lineIn(burning);
    expect(half).toBeCloseTo(second.size[1] / 2);
    expect(at[0]).toBeCloseTo(second.at[0] + second.size[0] / 2);
    // What is drawn is what is known to be there (under.ts).
    const time = (1 + 0.5) * BURN.seconds;
    expect(lookAt(farm, [at[0] - way[0], at[1]], time)).toBe(Look.burnt);
    expect(lookAt(farm, [at[0] + way[0], at[1]], time)).toBe(Look.stubble);
    // By day nothing of it is left.
    expect(plotLook(farm, first, 0, undefined)).toMatchObject({ before: Look.stubble, done: 0 });
  });
  it('gives way to straw again before it starts over, a character at a time', () => {
    const plots = strawOf(farm);
    const rests = burningOn(farm, (plots.length + BURN.rest / 2) * BURN.seconds)!;
    expect(rests.rests).toBeCloseTo(0.5);
    expect(burnLook(plots[0]!, rests)).toMatchObject({ after: Look.stubble, front: Front.settle, done: 0.5 }); // prettier-ignore
  });
  it('is listed while it burns, weak where it starts and where it ends', () => {
    const lineAt = (done: number, over = {}, heat = 1) => {
      const own = burnClock(farm, night(20, 0), HOURS)!;
      const plots = strawOf(farm).length + BURN.rest;
      const time = ((((1 + done) * BURN.seconds - own) % (plots * BURN.seconds)) + plots * BURN.seconds) % (plots * BURN.seconds); // prettier-ignore
      return linesOn([farm], { ...night(20, time), ...over }, HOURS, heat)[0];
    };
    const line = lineAt(0.5)!;
    expect(line.strength).toBeGreaterThan(0.75);
    expect(lineAt(0.01)!.strength).toBeLessThan(0.25);
    expect(lineAt(0.99)!.strength).toBeLessThan(0.25);
    expect(lineAt(0.5, {}, 0)!.strength).toBe(0);
    expect(lineAt(0.5, { minutes: 23 * 60 })).toBeUndefined();
    // While it rests somebody still stands by it.
    expect(lineAt(strawOf(farm).length - 1 + BURN.rest / 2)!).toMatchObject({ strength: 0 });
    const { at, before, half } = fieldFire(line, ground);
    const [[a, b], [c, d]] = [ground.meters(at), ground.meters(before)];
    expect(Math.hypot(c - a, d - b)).toBeCloseTo(1);
    expect(half).toBe(line.half);
  });
});

it('goes out in the rain and takes a while to catch again', () => {
  expect(heatAfter(1, 0.8, 100)).toBe(0);
  expect(heatAfter(0.5, 0.2, 100)).toBe(0.5);
  expect(heatAfter(0, 0, 10)).toBeGreaterThan(0);
  expect(heatAfter(0, 0, 10)).toBeLessThan(0.5);
  expect([heatFound(0), heatFound(1)]).toEqual([1, 0]);
});

it('dies down as the hours end, on the ground as in the light', () => {
  const at = (hour: number) => burnsAt(hour * 60, HOURS);
  expect([at(12), at(19), at(22), at(23), at(23.5), at(3)]).toEqual([0, 1, 1, 0, 0, 0]);
  expect(at(23 - BURN.dies / 120)).toBeCloseTo(0.5);
  expect(burnsAt(1200, undefined)).toBe(0);
  // Whoever watched it is still on the way home.
  const midnight = 0,
    listed = (hour: number) => linesOn(all.filter(burnsLate), { time: hour * 3600, minutes: hour * 60, midnight }, HOURS, at(hour)); // prettier-ignore
  expect(listed(23.02).length).toBeGreaterThan(0);
  expect(listed(23.02).every(({ strength }) => strength === 0)).toBe(true);
  expect([listed(23.5), listed(3)]).toEqual([[], []]);
});

it('breathes slower than twice a second', () => {
  let [ups, rises] = [0, false];
  for (let time = 0; time < 60; time += 0.05) {
    const up = flareOf(7, time + 0.05) > flareOf(7, time);
    if (up && !rises) ups++;
    rises = up;
    expect(flareOf(7, time)).toBeGreaterThanOrEqual(0.8);
    expect(flareOf(7, time)).toBeLessThanOrEqual(1);
  }
  expect(ups / 60).toBeLessThan(1);
});
