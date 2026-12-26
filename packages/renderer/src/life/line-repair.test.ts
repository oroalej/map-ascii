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
let orders: ServiceOrder[], run: Run, scouted: Pick<ServiceRun, 'over'>;
const release = vi.fn(),
  cancel = vi.fn();
/** Whether there is a curb from where they could get to it. */
let room: boolean;
const couldStop = vi.fn(() => room);
/** The yards in the city. */
let depots: unknown[];
let repair: LineRepair;
beforeEach(() => {
  orders = [];
  run = { ...parked };
  scouted = {};
  release.mockClear();
  cancel.mockClear();
  couldStop.mockClear();
  room = true;
  const send = (order: ServiceOrder) => (orders.push(order), order.scout ? scouted : run);
  depots = [];
  const world = {
    service: { send, release, cancel, couldStop },
    get depots() {
      return depots;
    },
  };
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

  it('only looks whether there is a way there while the line may still come down', () => {
    const scout = (id: number) => step(undefined, { ...call, id, scout: true });
    expect([scout(-1), scout(-1)]).toEqual([undefined, undefined]);
    scouted.over = 'done';
    expect(scout(-1)).toBe('able');
    scouted = {};
    expect(scout(-2)).toBeUndefined();
    scouted.over = 'no-way';
    expect(scout(-2)).toBe('refused');
    expect(orders.map(({ id, scout }) => [id, scout])).toEqual([
      ['line/-1', true],
      ['line/-2', true],
    ]);
    // Nobody has to look for a way where there is no curb.
    room = false;
    expect(scout(-3)).toBe('refused');
    expect(orders).toHaveLength(2);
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

  it('has one come from the yard of the power company, if the city has one', () => {
    const lends = vi.fn<(errand: { id: string }) => { run?: Run }>(() => lent),
      recalls = vi.fn(),
      lent: { run?: Run } = {};
    depots = [{ depot: {} }, { depot: { serves: 'power' }, lends, recalls }];
    expect(step()).toBe('coming');
    expect(lends).toHaveBeenCalledWith(expect.objectContaining({ id: 'line/4' }));
    // It gets out on the streets only later on.
    lent.run = run;
    expect([step(), step(0)]).toEqual(['coming', 'working']);
    step(undefined, null);
    expect([recalls.mock.calls, cancel.mock.calls, orders]).toEqual([[['line/4']], [], []]);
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
    expect(show()).toEqual([{ ...truck(), cones: [false, false] }]);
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
    // Folded over its tail it lies still, while they get in.
    expect(at(SHIFT.boards)).toEqual(at(SHIFT.swings));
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

  /** Who is on foot, m ahead of the truck and to its right, and the way they look. */
  const crew = (standing: number) => {
    step(standing);
    return show()
      .slice(1)
      .map(({ lng, lat, ahead }) => {
        const [[x, y], [ax, ay]] = [to([lng, lat]), to(ahead!)];
        return { along: x, across: -5 - y, way: [ax - x, y - ay] as const };
      });
  };

  it('is two of them who get out: one goes ahead and looks up, one gets in the basket', () => {
    expect(crew(0)).toEqual([]);
    const [out] = crew(0.6);
    expect([out!.along, out!.across].map((m) => Math.round(m))).toEqual([2, 2]);
    expect(crew(2)).toHaveLength(2);
    const before = crew(SHIFT.boards - 0.01);
    expect(before[0]!.along).toBeCloseTo(5, 1);
    expect(before[0]!.across).toBeCloseTo(2.3, 1);
    // Right beside the basket, as it lies over the tail.
    expect(before[1]!.along).toBeCloseTo(-3.7, 1);
    expect(crew(SHIFT.boards)).toHaveLength(1);
    // The other one keeps an eye on the basket, up beside the pole.
    const [there] = crew(10);
    expect(there!.way[0]).toBeLessThan(0);
    expect(there!.way[1]).toBeGreaterThan(0);
    expect(crew(SHIFT.folded)).toHaveLength(2);
    expect(crew(SHIFT.leaves - 0.05)).toEqual([]);
    step(10);
    const [, helper] = show();
    expect(helper!.people).toMatchObject([{ kind: 'crew', flap: 0 }]);
    expect(describeAgent(helper!)).toBe('Line worker (simulated)');
    // From afar, or in a full view, only the truck.
    expect([show(14), show(19, 1)].map((shown) => shown.length)).toEqual([1, 1]);
  });

  it('moves on evenly, whoever it is, and turns no faster than one does', () => {
    let last = crew(0.6);
    for (let s = 0.65; s < SHIFT.leaves; s += 0.05) {
      const now = crew(s);
      if (now.length === last.length)
        now.forEach(({ along, across, way }, i) => {
          const was = last[i]!;
          expect(Math.hypot(along - was.along, across - was.across)).toBeLessThan(0.08);
          expect(way[0] * was.way[0] + way[1] * was.way[1]).toBeGreaterThan(Math.cos(0.45));
        });
      last = now;
    }
  });

  it('has a cone out by each of them, once they are there', () => {
    const out = (standing: number) => (step(standing), show()[0]!.cones);
    expect(out(0.5)).toEqual([false, false]);
    expect(out(3)).toEqual([true, false]);
    expect([SHIFT.boards, 15, SHIFT.folded].map(out)).toEqual(Array(3).fill([true, true]));
    expect(out(SHIFT.folded + 1.2)).toEqual([false, false]);
  });
});
