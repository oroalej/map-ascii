import { localMetricProjection } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lngLatToTile } from '../raster/tile-space';
import { describeAgent } from './describe';
import { BOOM, LineRepair, SHIFT, type RepairCall } from './line-repair';
import type { DrivingRun, ServiceOrder, ServiceRun, ServiceStop } from './service-vehicles';
import type { LifeWorld, VisibleAgent } from './simulate';

const { from, to } = localMetricProjection([123, 13]);
const call: RepairCall = { id: 4, at: from([1, -9]), street: from([1, -4]) };

/** The tile it all happens in, and where the truck is in it. */
const tile = { z: 16, x: Math.floor((303 / 360) * 2 ** 16), y: 30_394 };
const parked = { life: { tile }, mover: lngLatToTile(tile, ...from([0, -5])) } as unknown as Run;
type Run = Pick<ServiceRun, 'standing' | 'over' | 'life' | 'mover'>;
/** A fleet with one truck, which does as the test says. */
let orders: ServiceOrder[], run: Run;
const release = vi.fn(),
  cancel = vi.fn();
/** Whether there is a curb from where they could get to it. */
let room: boolean;
const couldStop = vi.fn(() => room);
let repair: LineRepair;
beforeEach(() => {
  orders = [];
  run = { ...parked };
  release.mockClear();
  cancel.mockClear();
  couldStop.mockClear();
  room = true;
  const send = (order: ServiceOrder) => (orders.push(order), run);
  const world = { service: { send, release, cancel, couldStop } };
  repair = new LineRepair(world as unknown as LifeWorld);
});
/** One step of the simulation, with the truck standing at the pole for so long by now. */
const step = (standing?: number, called: RepairCall | null = call) => {
  run.standing = standing;
  repair.answer(called ?? undefined);
  repair.step();
  repair.answer(called ?? undefined);
  return repair.receipt?.state;
};
/** The truck heads east, 4 m north of the pole's side of the street. */
const truck = (): VisibleAgent => ({
  kind: 'vehicle',
  vehicle: 'linetruck',
  lng: from([0, -5])[0],
  lat: from([0, -5])[1],
  ahead: from([1, -5]),
  side: from([0, -6]),
  flap: 0,
});
const show = (zoom = 19, most = 100) => {
  const admitted = [truck()];
  repair.show(admitted, zoom, undefined, most);
  return admitted;
};
/** Where the basket is, m from the middle of the truck. */
const basket = ([shown]: VisibleAgent[]) => {
  const [x, y] = to(shown!.boom!.to);
  return [x, y + 5] as const;
};

describe('the call', () => {
  it('sends one truck to the pole, and tells how far it is', () => {
    expect(step()).toBe('coming');
    expect(step()).toBe('coming');
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ craft: 'linetruck' });
    const next = () => orders[0]!.next({} as DrivingRun);
    expect(next()).toMatchObject({ seconds: Infinity });
    // On the pole's side of the street, a little before it: whoever drives there has it to the right.
    const { at, off } = next() as ServiceStop;
    expect(to(at).map(Math.round)).toEqual([1 - BOOM.before, -9]);
    // Neither right under it, nor too far for the boom.
    expect(off).toMatchObject({ of: call.at, from: BOOM.least });
    expect(off!.to).toBeLessThan(BOOM.reach);
    expect(step(0)).toBe('working');
    expect(step(SHIFT.folds)).toBe('working');
    expect(step(SHIFT.folded)).toBe('done');
    expect(next()).toBe('done');
    expect(release).not.toHaveBeenCalled();
    // They are heard before they go, and nobody asks for them any more.
    expect(step(SHIFT.leaves - 0.1, null)).toBeUndefined();
    expect(release).not.toHaveBeenCalled();
    step(SHIFT.leaves, null);
    step(undefined, null);
    expect(release.mock.calls).toEqual([['line/4']]);
    expect([orders.length, cancel.mock.calls]).toEqual([1, []]);
  });

  it('is done for good, however long it goes on after the truck has left', () => {
    for (const standing of [0, SHIFT.folded, SHIFT.leaves, undefined, undefined]) step(standing);
    expect(repair.receipt).toEqual({ id: 4, state: 'done' });
    expect([orders.length, release.mock.calls.length]).toEqual([1, 1]);
  });

  it('is refused where nobody can come', () => {
    step();
    run.over = 'no-way';
    expect(step()).toBe('refused');
  });

  it('only looks whether they could get there while the line may still come down', () => {
    const scout = (id: number) => step(undefined, { ...call, id, scout: true });
    expect([scout(-1), scout(-1)]).toEqual(['able', 'able']);
    room = false;
    expect(scout(-1)).toBe('able');
    expect(couldStop).toHaveBeenCalledOnce();
    expect(scout(-2)).toBe('refused');
    expect(orders).toHaveLength(0);
    expect(show()).toEqual([truck()]);
  });

  it('has them turn back when it is withdrawn, or the map begins anew', () => {
    step();
    step(3, null);
    expect(cancel.mock.calls).toEqual([['line/4']]);
    step();
    expect(orders).toHaveLength(2);
    repair.clear();
    expect([cancel.mock.calls.length, repair.receipt]).toEqual([2, undefined]);
    // Another line is another truck.
    step(undefined, { ...call, id: 5 });
    expect(orders.map(({ id }) => id)).toEqual(['line/4', 'line/4', 'line/5']);
  });

  it('leaves everything alone when there is none', () => {
    step(undefined, null);
    expect([repair.receipt, orders]).toEqual([undefined, []]);
    expect(show()).toEqual([truck()]);
  });
});

describe('what is seen of them', () => {
  it('is only the truck on its way there and once they have packed up', () => {
    step();
    expect(show()).toEqual([truck()]);
    step(SHIFT.leaves);
    expect(show()).toEqual([truck()]);
  });

  it('is the boom that swings from its tail to the pole, and back', () => {
    const at = (standing: number) => (step(standing), basket(show()));
    const ways: number[] = [];
    let last = at(SHIFT.swings + 0.01);
    expect(last[0]).toBeCloseTo(BOOM.turns - BOOM.folded, 1);
    expect(last[1]).toBeCloseTo(0, 1);
    for (let s: number = SHIFT.swings + 0.1; s <= SHIFT.up; s += 0.1) {
      const now = at(s);
      ways.push(Math.hypot(now[0] - last[0], now[1] - last[1]));
      last = now;
    }
    // Not in jumps, on the pole's side all the way, and to just before the pole.
    expect(Math.max(...ways)).toBeLessThan(0.5);
    const there = at(SHIFT.up);
    expect(there[0]).toBeCloseTo(1, 1);
    expect(there[1]).toBeCloseTo(-4 + BOOM.short, 1);
    expect(at(SHIFT.folds)).toEqual(there);
    step(SHIFT.folded + 0.1);
    expect(show()[0]).not.toHaveProperty('boom');
  });

  it('is the boom of the truck that is at the pole, not of one on its way home', () => {
    step(10);
    const home = {
      ...truck(),
      lng: from([60, -5])[0],
      ahead: from([61, -5]),
      side: from([60, -6]),
    };
    const admitted = [home, truck()];
    repair.show(admitted, 19, undefined, 100);
    expect(admitted.map(({ boom }) => !!boom)).toEqual([false, true, false]);
    run.mover = undefined;
    expect(show()).toEqual([truck()]);
  });

  it('is somebody at work on the line only while the boom is there', () => {
    const works = (standing: number) => (step(standing), show()[0]!.boom?.works);
    expect([SHIFT.up, 10, SHIFT.folds].map(works)).toEqual([false, true, false]);
  });

  it('reaches no further than the boom does', () => {
    const far = { ...call, at: from([0, 40]) };
    step(undefined, far);
    step(10, far);
    const [x, y] = basket(show());
    expect(Math.hypot(x - BOOM.turns, y)).toBeCloseTo(BOOM.reach, 1);
  });

  it('is another one beside the truck, who gets down, looks up, and gets in again', () => {
    const helper = (standing: number) => (step(standing), show()[1]);
    const south = (agent?: VisibleAgent) => agent && -5 - to([agent.lng, agent.lat])[1];
    expect(helper(0)).toBeUndefined();
    expect(south(helper(0.5))).toBeGreaterThan(1.2);
    const there = helper(10)!;
    expect(there.people).toMatchObject([{ kind: 'crew', flap: 0 }]);
    expect(describeAgent(there)).toBe('Line worker (simulated)');
    expect(south(there)).toBeCloseTo(2.3, 1);
    expect(helper(12)).toMatchObject({ lng: there.lng, drawSeed: there.drawSeed });
    expect(helper(SHIFT.leaves - 0.4)!.lng).toBeLessThan(there.lng);
    // From afar, or in a full view, only the truck.
    step(10);
    expect([show(14), show(19, 1)].map((shown) => shown.length)).toEqual([1, 1]);
  });
});
