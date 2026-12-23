import { beforeEach, expect, it, vi } from 'vitest';
import { HOLD } from '../input';
import { holdOf } from '../life/hold';
import type { VisibleAgent } from '../life/simulate';
import { Hold, type HoldMap } from './hold';

const agent = (over: Partial<VisibleAgent>) =>
  ({ kind: 'person', inspectionId: 7, lng: 1, lat: 2, flap: 0, ...over }) as VisibleAgent;
const cat = agent({ kind: 'cat' });

it.each<[string, Partial<VisibleAgent>, ReturnType<typeof holdOf>]>([
  ['a cat', { kind: 'cat' }, 'pet'],
  ['a dog', { kind: 'dog' }, 'pet'],
  ['a person', {}, 'lift'],
  ['a tricycle', { kind: 'vehicle', vehicle: 'tricycle' }, 'lift'],
  ['a bicycle', { kind: 'vehicle', vehicle: 'bicycle' }, 'lift'],
  ['a parked tricycle', { kind: 'vehicle', vehicle: 'tricycle', parked: true }, undefined],
  ['a jeepney', { kind: 'vehicle', vehicle: 'jeepney' }, undefined],
  ['a bird', { kind: 'bird' }, undefined],
  ['someone in a procession', { event: true }, undefined],
  ['a vendor with a cart', { vehicle: 'cart' }, undefined],
  ['a peddler', { peddler: { prop: 'basket' } as VisibleAgent['peddler'] }, undefined],
  ['a paddler', { aboard: true }, undefined],
  ['someone nobody knows', { inspectionId: undefined }, undefined],
])('holds %s', (_name, over, act) => {
  expect(holdOf(agent(over))).toBe(act);
});

const grip = { move: vi.fn(), end: vi.fn() };
const map = {
  whoAt: vi.fn<HoldMap['whoAt']>(),
  find: vi.fn<HoldMap['find']>(),
  seen: vi.fn<HoldMap['seen']>(),
  groundAt: vi.fn<HoldMap['groundAt']>(),
  groundAct: vi.fn<HoldMap['groundAct']>(),
  take: vi.fn<HoldMap['take']>(),
};
let now = 0;
beforeEach(() => {
  vi.resetAllMocks();
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  map.whoAt.mockReturnValue(null);
  map.groundAt.mockReturnValue([3, 4]);
  map.groundAct.mockReturnValue('rain');
  map.take.mockReturnValue(grip);
});
const press = (type = 'mouse') => new Hold([10, 20], type, map);
/** The characters of the ring at a time, lit ones as they are and dim ones as dots. */
const ring = (hold: Hold) => {
  const lit: string[] = [];
  let across = 0,
    dim = 0;
  const mark = (glyph: string, dx: number, _dy: number, color: number) => {
    across = Math.max(across, dx);
    if (color === 0x8fc7ff) lit.push(glyph);
    else dim++;
  };
  hold.ring(now)?.draw!({ mark } as never);
  return { lit: lit.length, dim, across };
};

it('has a ring that is dim at first, fills, and is gone with the hold', () => {
  const hold = press();
  expect(hold.ring(now)).toBeUndefined();
  hold.waits();
  const start = ring(hold);
  now += (HOLD.ms - HOLD.showMs) / 2;
  const half = ring(hold);
  expect(start.lit).toBeLessThan(3);
  expect(half.lit).toBeGreaterThan(half.dim / 3);
  expect(half.lit + half.dim).toBe(start.lit + start.dim);
  now += (HOLD.ms - HOLD.showMs) / 2;
  expect(ring(hold).dim).toBe(0);
  const finger = press('touch');
  finger.waits();
  expect(ring(finger).across).toBeGreaterThan(start.across);
  hold.holds();
  expect(hold.ring(now)).toBeUndefined();
});

it('is on the ground where nobody is, and on nothing where a name is in the way', () => {
  press().waits();
  const hold = press();
  hold.waits();
  expect(hold.holds()).toBeDefined();
  expect(map.take).toHaveBeenCalledWith({ act: 'rain', at: [3, 4] }, [10, 20], 'mouse');
  map.whoAt.mockReturnValue(undefined);
  const name = press();
  name.waits();
  expect([name.ring(now), name.busy, name.holds()]).toEqual([undefined, false, undefined]);
});

it('keeps whom it is on still meanwhile, and takes them where they are by then', () => {
  map.whoAt.mockReturnValue(cat);
  const moved = { ...cat, lng: 9 };
  map.find.mockReturnValue(moved);
  const hold = press();
  expect([hold.still, hold.busy]).toEqual([undefined, false]);
  hold.waits();
  expect([hold.still, hold.busy]).toEqual([7, true]);
  expect(hold.ring(now)!.at).toEqual([9, 2]);
  hold.holds();
  expect(map.take).toHaveBeenCalledWith({ act: 'pet', agent: moved }, [10, 20], 'mouse');
  expect([hold.still, hold.busy]).toEqual([undefined, true]);
});

it('is on the ground after all when they are hidden, and on nobody when they are gone', () => {
  map.whoAt.mockReturnValue(cat);
  map.find.mockReturnValue(cat);
  map.seen.mockImplementation((_agent, done) => done(false));
  const hidden = press();
  hidden.waits();
  hidden.holds();
  expect(map.take).toHaveBeenLastCalledWith({ act: 'rain', at: [3, 4] }, [10, 20], 'mouse');
  map.seen.mockReset();
  map.take.mockClear();
  const gone = press();
  gone.waits();
  map.find.mockReturnValue(undefined);
  expect(gone.holds()).toBeUndefined();
  expect(map.take).not.toHaveBeenCalled();
});

it('lets go once, whoever ends it', () => {
  const hold = press();
  hold.waits();
  const held = hold.holds()!;
  held.move!([1, 1]);
  hold.drop();
  held.end(false);
  // Nothing is led any more: the drag is the map's.
  expect(held.move).toBeUndefined();
  expect(grip.end.mock.calls).toEqual([[true]]);
  expect(grip.move).toHaveBeenCalledOnce();
  expect(hold.busy).toBe(false);
});
