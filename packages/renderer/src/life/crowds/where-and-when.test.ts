import { describe, expect, it } from 'vitest';
import { activityLevels } from '../config';
import { PolygonIndex } from '../occupancy';
import { crowdTown, type CrowdTown } from '../testing/crowd-town';
import { at } from '../testing/service';

const [RUSH, NOON] = [7 * 60, 12 * 60];
const run = (t: CrowdTown, seconds: number, dt = 0.05) => t.until(() => false, seconds, dt);
const crowd = (t: CrowdTown) => [...t.crowds().cabs(undefined), ...t.crowds().onFoot(undefined, 1)];
const drift = ({ world }: CrowdTown) => [...world.tiles.values()][0]!.drift;

describe('when there are crowds', () => {
  it('only in the city of today', () => {
    const t = crowdTown(RUSH);
    run(t, 2);
    expect(crowd(t).length).toBeGreaterThan(40);
    expect(drift(t)).toBeGreaterThan(0);
    // In another year the time of day and the date are known as well.
    delete t.env.today;
    run(t, 0.1);
    expect(crowd(t)).toEqual([]);
    expect(drift(t)).toBe(0);
  });

  it('they go on over midnight, but not when another hour is chosen', () => {
    const t = crowdTown(24 * 60 - 0.01);
    run(t, 2);
    const before = new Set(crowd(t).map(({ owner }) => owner));
    expect(before.size).toBeGreaterThan(5);
    const stay = () => crowd(t).filter(({ owner }) => before.has(owner)).length;
    t.env.minutes = 0.01;
    run(t, 0.1);
    expect(stay()).toBeGreaterThan(before.size * 0.9);
    t.env.minutes = NOON;
    run(t, 0.1);
    expect(stay()).toBe(0);
  });

  it('nobody is left once the streets are taken away', () => {
    const t = crowdTown(NOON);
    run(t, 1);
    t.world.clearTiles();
    expect(crowd(t)).toEqual([]);
  });
});

describe('where there are crowds', () => {
  it('nobody gathers in a street that an event has for itself, and no tricycle drives off', () => {
    const t = crowdTown(NOON);
    const everywhere = new PolygonIndex();
    const [near, far] = [-50, 900];
    everywhere.add([
      [
        { x: near, y: near },
        { x: far, y: near },
        { x: far, y: far },
        { x: near, y: far },
      ],
    ]);
    run(t, 1);
    const { lines, waves, walkers } = t.parts();
    t.world.trafficClosure = () => everywhere;
    const cabs = lines.all.map(({ cabs }) => cabs.leaving.length + cabs.line.length);
    const known = new Set(walkers.all);
    const gathered = () =>
      waves.all.reduce((sum, { waits: [a, b] }) => sum + a.length + b.length, 0);
    const before = gathered();
    expect(before).toBeGreaterThan(5);
    run(t, 25, 0.1);
    expect(lines.all.map(({ cabs }) => cabs.leaving.length + cabs.line.length)).toEqual(cabs);
    expect(gathered()).toBeLessThanOrEqual(before);
    expect(walkers.all.filter((one) => !known.has(one))).toEqual([]);
  });

  it('with little room it is people who stay away, always the same ones, not the tricycles', () => {
    const t = crowdTown(RUSH);
    run(t, 2);
    const seen = (room: number) =>
      new Set(
        t
          .crowds()
          .onFoot(t.bounds, 1, room)
          .map((o) => o.owner),
      );
    const [some, fewer] = [seen(30), seen(20)];
    expect([some.size, fewer.size]).toEqual([30, 20]);
    expect([...fewer].every((one) => some.has(one))).toBe(true);
    const drawn = t.world.visible(
      18.5,
      activityLevels(1),
      at([300, 250]),
      undefined,
      t.bounds,
      1,
      4,
    );
    const inLine = drawn.filter(({ fieldLabel }) => fieldLabel?.includes('in line'));
    expect(inLine.length).toBe(
      t
        .crowds()
        .cabs(t.bounds)
        .filter(({ agent }) => agent.vehicle === 'tricycle').length,
    );
  });
});
