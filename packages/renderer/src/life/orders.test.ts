import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lngLatToTile } from '../raster/tile-space';
import { activityLevels } from './config';
import { LABELS } from './crash-play';
import { LifeLine } from './geometry';
import type { Order, OrderKind, OrderReceipt } from './orders';
import { ROUND } from './garbage-round';
import { SERVICE, type ServiceRun } from './service-vehicles';
import type { VisibleAgent } from './simulate';
import { housedRows } from './testing/housed-rows';
import { at, grid, home, homePm, serviceTown, type Streets } from './testing/service';

/** A railway that crosses all the columns between two of the rows. */
const RAIL: Streets = [{ id: 'rail', points: [[-20, 380], [620, 380]], width: 3, kind: LifeLine.rail }]; // prettier-ignore

let t: ReturnType<typeof serviceTown>;
let seen: Set<string>, ids: number;
const receipts = () => t.world.orders?.receipts ?? [];
/** Somebody clicks there, m from the corner; it is sent along until it is answered. */
function call(kind: OrderKind, x: number, y: number) {
  const order: Order = { id: ++ids, kind, at: at([x, y]) };
  t.acts = { orders: [order] };
  t.until(() => receipts().some(({ id }) => id === order.id), 30, 0.1);
  const receipt = receipts().find(({ id }) => id === order.id);
  t.acts = undefined;
  t.step();
  return receipt;
}
const drawn = () => t.world.visible(18, activityLevels(1), at([300, 300]));
/** Whether something shows sooner or later, looked for once a second. */
function shows(what: (agents: VisibleAgent[]) => boolean, seconds: number) {
  let next = 0,
    done = false;
  const took = t.until(
    () => done,
    seconds,
    0.1,
    () => {
      if ((next += 0.1) < 1) return;
      next = 0;
      const agents = drawn();
      for (const { vehicle, works } of agents) for (const name of [vehicle, works?.kind]) if (name) seen.add(name); // prettier-ignore
      done = what(agents);
    },
  );
  return done ? took : Infinity;
}
/** How far a place is from another one, m. */
const farFrom = (place: readonly [number, number] | undefined, x: number, y: number) => {
  const p = lngLatToTile(home, ...place!);
  return Math.hypot(p.x / homePm - x, p.y / homePm - y);
};

beforeEach(() => {
  t = housedRows(RAIL);
  seen = new Set();
  ids = 0;
  t.step();
});

describe('an accident that somebody calls for', () => {
  it('has two cars come out of their garages and bump near the click, even with nobody about', () => {
    const answer = call('accident', 220, 300)!;
    expect(answer.state).toBe('comes');
    expect(farFrom(answer.at, 220, 300)).toBeLessThan(45);
    expect(shows((agents) => agents.filter(({ wreck }) => wreck).length === 2, 60)).toBeLessThan(
      40,
    );
  });
  it('brings the police and a tow truck, which takes the car away, and then all is as before', () => {
    call('accident', 220, 300);
    expect(shows((agents) => agents.some(({ vehicle }) => vehicle === 'towtruck'), 120)).toBeLessThan(120); // prettier-ignore
    expect(seen.has('police')).toBe(true);
    // It looks the same on the bed as it did in the street.
    const looks = new Set<number | undefined>();
    const gone = (agents: VisibleAgent[]) => {
      for (const { tow } of agents) if (tow?.load) looks.add(tow.load.look);
      return !agents.some(({ wreck, vehicle }) => wreck || vehicle === 'towtruck');
    };
    expect(shows(gone, 240)).toBeLessThan(240);
    expect([looks.size, looks.has(undefined)]).toEqual([1, false]);
  });
  it('leaves nobody behind who stands in the street, once the view has been elsewhere', () => {
    call('accident', 220, 300);
    expect(shows((agents) => agents.some(({ vehicle }) => vehicle === 'police'), 60)).toBeLessThan(
      60,
    );
    t.until(() => false, 12, 0.1);
    expect(t.world.crash!.paces.size).toBeGreaterThan(0);
    t.look([900, 900, 1300, 1300]);
    t.until(() => false, 20, 0.1);
    t.look([100, 100, 500, 500]);
    expect(t.world.crash!.paces.size).toBe(0);
    expect(t.until(() => t.world.service.idle, 90, 0.1)).toBeLessThan(90);
    expect(drawn().filter(({ wreck, beacon }) => wreck || beacon)).toEqual([]);
    expect(call('accident', 220, 300)).toMatchObject({ state: 'comes' });
  });
  it('is over once one of the two is taken away, and frees the other', () => {
    call('accident', 220, 300);
    expect(shows((agents) => agents.some(({ vehicle }) => vehicle === 'police'), 60)).toBeLessThan(
      60,
    );
    const { crash } = t.world;
    const [held] = [...crash!.paces.keys()];
    for (const life of t.lives()) life.movers.splice(0, life.movers.length, ...life.movers.filter((m) => m !== held)); // prettier-ignore
    t.step();
    expect([crash!.any, crash!.paces.size]).toEqual([false, 0]);
    expect(t.until(() => t.world.service.idle, 90, 0.1)).toBeLessThan(90);
  });
  it('is over once its cars have gone, and a click works again after as many as there may be', () => {
    const places = [[220, 300], [380, 300], [220, 460], [380, 460]] as const; // prettier-ignore
    const states = () => places.map(([x, y]) => call('accident', x, y)?.state);
    expect(states()).toEqual(['comes', 'comes', 'comes', 'full']);
    const left = () => (t.world.crash as unknown as { called: unknown[] }).called.length;
    expect(left()).toBe(3);
    expect(t.until(() => !left(), 400, 0.1)).toBeLessThan(300);
    expect(call('accident', 220, 300)).toMatchObject({ state: 'comes' });
  });
  it('is over too when the one who rides along never gets to the tow truck', () => {
    call('accident', 220, 300);
    type Scene = { clears: boolean; people: { label: string; pace: number }[] };
    const called = () => (t.world.crash as unknown as { called: { scene?: Scene }[] }).called;
    let slowed = 0;
    const slows = () => {
      const scene = called()[0]?.scene;
      if (scene?.clears) for (const one of scene.people) if (one.label === LABELS.driver && one.pace > 0.05) [one.pace, slowed] = [0.05, slowed + 1]; // prettier-ignore
    };
    expect(t.until(() => !called().length, 400, 0.1, slows)).toBeLessThan(300);
    expect(slowed).toBe(1);
  });
  it('is answered where none can be: no street, or as many as there may be', () => {
    expect(call('accident', 220, 220)).toMatchObject({ state: 'none' });
    call('accident', 220, 300);
    expect(call('accident', 220, 300)).toMatchObject({ state: 'full' });
  });
});

describe('a road repair that somebody calls for', () => {
  it('closes a lane at any hour, digs, and leaves new asphalt once all of it is gone', () => {
    const answer = call('repair', 220, 300)!;
    expect(answer.state).toBe('comes');
    expect(farFrom(answer.at, 220, 300)).toBeLessThan(45);
    expect(shows((agents) => agents.some(({ works }) => works), 60)).toBeLessThan(60);
    const { orders } = t.world;
    t.until(() => !!orders!.patches.length && !drawn().some(({ works }) => works), 300, 0.1);
    expect(orders!.patches.length).toBeGreaterThan(0);
    expect(drawn().some(({ works }) => works)).toBe(false);
    // Another year has another street.
    t.env = { ...t.env, today: undefined };
    t.step();
    expect(orders!.patches).toHaveLength(0);
  });
});

it('finds a place for a crew within a second', () => {
  const steps = () => {
    const order: Order = { id: ++ids, kind: 'repair', at: at([220, 300]) };
    t.acts = { orders: [order] };
    return t.until(() => receipts().length > 0, 30, 0.1);
  };
  expect(steps()).toBeLessThan(1);
});

it('sends a crew to the next place where nobody would get past them at the nearest', () => {
  const { narrows } = t.world,
    get = narrows.get.bind(narrows),
    tried = new Set<string>();
  const none = vi.spyOn(narrows, 'get').mockImplementation((id) => {
    const state = get(id);
    if (state) tried.add(id);
    return state && [...tried].indexOf(id) < 2 ? { ...state, may: false } : state;
  });
  expect(call('repair', 220, 300)).toMatchObject({ state: 'comes' });
  expect(tried.size).toBe(3);
  // Where there is no such place it says so, and the street is as before.
  none.mockImplementation((id) => get(id) && { ...get(id)!, may: false });
  expect(call('repair', 220, 460)).toMatchObject({ state: 'none' });
  t.step();
  expect([...narrows.all()]).toHaveLength(1);
});

describe('a train that somebody calls for', () => {
  it('comes by, and the crossings close for it', () => {
    const answer = call('train', 380, 390)!;
    expect(answer.state).toBe('comes');
    expect(farFrom(answer.at, 380, 380)).toBeLessThan(2);
    const [life] = t.lives();
    const train = () => life!.movers.find((m) => m.train);
    const { crossings } = life!.railCrossings;
    expect(crossings.length).toBeGreaterThan(0);
    let closed = false;
    t.until(() => closed && !train(), 180, 0.05, () => void (closed ||= crossings.some((one) => one.closed))); // prettier-ignore
    expect(closed).toBe(true);
  });
  it('is the same one for whoever clicks twice', () => {
    const orders = [360, 390].map((x, i): Order => ({
      id: i + 1,
      kind: 'train',
      at: at([x, 385]),
    }));
    t.acts = { orders };
    t.until(() => receipts().length > 1, 15);
    expect(receipts().map(({ state }) => state)).toEqual(['comes', 'comes']);
  });
  it('comes after the one that has just been by', () => {
    call('train', 300, 380);
    const [life] = t.lives();
    const trains = () => life!.movers.filter((m) => m.train);
    const [first] = trains();
    const x = () => first!.x / homePm;
    const from = x();
    // All of it is past the place, and still in view.
    t.until(() => (from < 300 ? x() > 430 : x() < 170), 120);
    expect(call('train', 300, 380)).toMatchObject({ state: 'slow' });
    expect(t.until(() => trains().some((m) => m !== first), 120)).toBeLessThan(120);
  });
  it('needs a railway', () => {
    expect(call('train', 220, 300)).toMatchObject({ state: 'none' });
  });
});

describe('a garbage truck that somebody calls for', () => {
  it('comes at any hour, stops near the click, and neighbors bring their bags', () => {
    const answer = call('garbage', 220, 300)!;
    expect(answer.state).toBe('comes');
    expect(farFrom(answer.at, 220, 300)).toBeLessThan(65);
    expect(shows((agents) => agents.some(({ vehicle }) => vehicle === 'garbagetruck'), 90)).toBeLessThan(90); // prettier-ignore
    expect(shows((agents) => agents.some(({ bag }) => bag), 120)).toBeLessThan(120);
  });
  it('goes to the marked place first, and is followed until it is there', () => {
    const order: Order = { id: ++ids, kind: 'garbage', at: at([220, 300]) };
    t.acts = { orders: [order] };
    const state = () => receipts()[0]?.state;
    t.until(() => !!state(), 30);
    expect(receipts()[0]).toMatchObject({ state: 'comes', followed: true });
    expect(t.until(() => state() !== 'comes', 240, 0.1)).toBeLessThan(150);
    const [{ at: mark, state: end } = {}] = receipts();
    expect(end).toBe('here');
    const agents = drawn().filter(({ vehicle }) => vehicle === 'garbagetruck');
    const off = agents.map(({ lng, lat }) => {
      const p = lngLatToTile(home, lng, lat);
      return farFrom(mark, p.x / homePm, p.y / homePm);
    });
    expect(Math.min(...off)).toBeLessThan(8);
  });
  it('comes fast, and is like any other from when it is there', () => {
    const sent = vi.spyOn(t.world.service, 'send');
    const order: Order = { id: ++ids, kind: 'garbage', at: at([220, 300]) };
    t.acts = { orders: [order] };
    const run = () => sent.mock.results.at(-1)?.value as ServiceRun | undefined,
      pace = () => run()!.mover!.speed / run()!.life!.perMeter,
      goes = () => run()!.mover!.service!.goes;
    t.until(() => (run()?.life ? t.world.service.wayLeft(run()!) : undefined) !== undefined, 60, 0.1); // prettier-ignore
    t.until(() => false, 1, 0.1);
    expect([pace(), goes()]).toEqual([expect.closeTo(ROUND.called.pace), true]);
    t.until(() => receipts()[0]?.state === 'here', 150, 0.1);
    t.until(() => false, 1, 0.1);
    const usual = () => {
      expect(pace()).toBeLessThanOrEqual(SERVICE.pace[1] + 0.01);
      expect(goes()).toBeUndefined();
    };
    usual();
    t.until(() => run()!.made > 0 && run()!.standing === undefined, 120, 0.1);
    t.until(() => false, 1, 0.1);
    usual();
  });
  it('is lost, with nobody still waiting for it, once the streets are cleared', () => {
    const order: Order = { id: ++ids, kind: 'garbage', at: at([220, 300]) };
    t.acts = { orders: [order] };
    t.until(() => receipts()[0]?.state === 'comes', 30);
    t.world.orders!.clear();
    t.step();
    expect(receipts()).toEqual([{ id: order.id, state: 'lost' }]);
    // Nor is one sent for the same click again.
    expect(shows((agents) => agents.some(({ vehicle }) => vehicle === 'garbagetruck'), 20)).toBe(Infinity); // prettier-ignore
  });
  it('stands in its lane where the blocks are too short to pull over', () => {
    t = serviceTown(grid(-20, 620, 40), [100, 100, 500, 500], undefined, [[210, 285, 8, 6]]);
    t.env = { rain: 0, minutes: 10 * 60, today: 20_000 };
    t.step();
    const order: Order = { id: ++ids, kind: 'garbage', at: at([200, 300]) };
    t.acts = { orders: [order] };
    t.until(() => receipts()[0]?.state === 'here', 200, 0.1);
    expect(receipts()[0]).toMatchObject({ state: 'here' });
    expect(farFrom(receipts()[0]!.at, 200, 300)).toBeLessThan(25);
    expect(t.world.service.paces.size).toBe(1);
    // It drives on again, once what lies at the curb is in.
    expect(t.until(() => !t.world.service.paces.size, 120, 0.1)).toBeLessThan(120);
  });
  /** Steps until it is on its way, so far from its mark at most, and then has it stand there for good. */
  const jam = (most: number, least = 0) => {
    const order: Order = { id: ++ids, kind: 'garbage', at: at([220, 300]) };
    t.acts = { orders: [order] };
    const { service } = t.world,
      sent = vi.spyOn(service, 'send');
    const run = () => sent.mock.results.at(-1)?.value as ServiceRun | undefined;
    const left = () => (run() && service.wayLeft(run()!)) ?? Infinity;
    t.until(() => left() < most, 200, 0.1);
    const stuck = run()!;
    expect(left()).toBeGreaterThan(least);
    if (stuck.pace) stuck.pace = 0;
    stuck.mover!.speed = 0;
    return { sent, run };
  };
  it('stops right where it is if it is stuck near its mark, and the mark goes there', () => {
    const { sent } = jam(40, 28);
    const [{ at: was }] = receipts() as [OrderReceipt];
    expect(t.until(() => receipts()[0]?.state === 'here', 60, 0.1)).toBeLessThan(40);
    expect(receipts()[0]!.at).not.toEqual(was);
    expect(farFrom(receipts()[0]!.at, 220, 300)).toBeLessThan(60);
    expect(sent).toHaveBeenCalledTimes(1);
  });
  it('is followed by another one if it is stuck far from its mark', () => {
    const { sent, run } = jam(150, 75),
      { id } = run()!,
      stuck = run()!.mover!;
    expect(stuck.service!.goes).toBe(true);
    expect(t.until(() => sent.mock.calls.length > 1, 90, 0.1)).toBeLessThan(75);
    // That one has no hurry any more, and nobody lets it go first.
    t.step();
    expect(stuck.speed / t.lives()[0]!.perMeter).toBeLessThanOrEqual(SERVICE.pace[1] + 0.01);
    expect(stuck.service!.goes).toBeUndefined();
    expect(run()!.id).not.toBe(id);
    t.until(() => receipts()[0]?.state === 'here', 150, 0.1);
    expect(receipts()[0]).toMatchObject({ state: 'here' });
  });
  it('is followed by another one where it would have to go a long way round to the next place', () => {
    const order: Order = { id: ++ids, kind: 'garbage', at: at([220, 300]) };
    t.acts = { orders: [order] };
    const { service } = t.world,
      sent = vi.spyOn(service, 'send'),
      left = vi.spyOn(service, 'wayLeft');
    const run = () => sent.mock.results.at(-1)?.value as ServiceRun | undefined;
    t.until(() => !!run()?.stop && (service.wayLeft(run()!) ?? Infinity) < 200, 90, 0.1);
    const first = run()!;
    // There is no way to the place any more, and only a long one to the next.
    left.mockReturnValue(undefined);
    t.until(() => !first.stop, ROUND.noWay + 5, 0.1);
    left.mockReturnValue(ROUND.far + 50);
    expect(t.until(() => sent.mock.calls.length > 1, 20, 0.1)).toBeLessThan(10);
    expect([first.pace, first.goes]).toEqual([undefined, undefined]);
    // That is far for the second one too, but it comes from outside: nobody else is sent.
    t.until(() => false, 30, 0.1);
    expect(sent).toHaveBeenCalledTimes(2);
    left.mockRestore();
    t.until(() => receipts()[0]?.state === 'here', 200, 0.1);
    expect(receipts()[0]).toMatchObject({ state: 'here' });
  });
  it('is followed by two more at most if they are all stuck far from there, and then says so', () => {
    const { sent, run } = jam(150, 75);
    const stand = () => {
      const { mover, stop } = run()!;
      if (!mover || !stop || (t.world.service.wayLeft(run()!) ?? Infinity) > 150) return;
      run()!.pace = 0;
      mover.speed = 0;
    };
    t.until(() => receipts()[0]?.state !== 'comes', 330, 0.1, stand);
    expect(receipts()[0]).toMatchObject({ state: 'lost' });
    expect(sent).toHaveBeenCalledTimes(3);
  });
  it.each([
    ['finds no other place there', 0],
    ['has tried for long enough', ROUND.called.patience],
  ])('has no more hurry than any other once it %s', (_, seconds) => {
    const order: Order = { id: ++ids, kind: 'garbage', at: at([220, 300]) };
    t.acts = { orders: [order] };
    const { service } = t.world,
      sent = vi.spyOn(service, 'send');
    const run = () => sent.mock.results.at(-1)?.value as ServiceRun | undefined;
    t.until(() => !!run()?.stop && (service.wayLeft(run()!) ?? Infinity) < 200, 90, 0.1);
    const truck = run()!;
    expect([truck.pace, truck.goes]).toEqual([ROUND.called.pace, true]);
    // There is no way to the place any more, nor another one near it; or it only took too long.
    if (!seconds) {
      vi.spyOn(service, 'stopNear').mockReturnValue(undefined);
      vi.spyOn(service, 'wayLeft').mockReturnValue(undefined);
    } else {
      const [round] = (t.world.orders as unknown as { trucks: { age: number }[] }).trucks;
      round!.age = seconds;
      service.askAgain(truck);
    }
    t.until(() => receipts()[0]?.state === 'lost', 30, 0.1);
    expect(receipts()[0]).toMatchObject({ state: 'lost' });
    expect(sent).toHaveBeenCalledTimes(1);
    t.step();
    t.step();
    expect([truck.pace, truck.goes]).toEqual([undefined, undefined]);
    const { mover, life } = truck;
    expect(mover!.service?.goes).toBeUndefined();
    expect(mover!.speed / life!.perMeter).toBeLessThanOrEqual(SERVICE.pace[1] + 0.01);
  });
  it('gets there also if its time is over while it drives up to the place', () => {
    const order: Order = { id: ++ids, kind: 'garbage', at: at([220, 300]) };
    t.acts = { orders: [order] };
    const { service } = t.world,
      sent = vi.spyOn(service, 'send');
    const left = () => {
      const run = sent.mock.results.at(-1)?.value as ServiceRun | undefined;
      return (run?.stop && service.wayLeft(run)) ?? Infinity;
    };
    t.until(() => left() < ROUND.called.nearly - 20, 120, 0.1);
    const [round] = (t.world.orders as unknown as { trucks: { age: number }[] }).trucks;
    round!.age = ROUND.called.patience;
    t.until(() => receipts()[0]?.state !== 'comes', 60, 0.1);
    expect(receipts()[0]).toMatchObject({ state: 'here' });
    expect(sent).toHaveBeenCalledTimes(1);
  });
  it('says so where it cannot get there', () => {
    const order: Order = { id: ++ids, kind: 'garbage', at: at([220, 300]) };
    t.acts = { orders: [order] };
    t.until(() => receipts()[0]?.state === 'comes', 30);
    t.world.service.send = (order) => ({ order, id: order.id, made: 0, over: 'no-way' });
    for (const life of t.lives()) life.movers.length = 0;
    expect(t.until(() => receipts()[0]?.state !== 'comes', 360, 0.1)).toBeLessThan(360);
    expect(receipts()[0]).toMatchObject({ state: 'lost' });
  });
  it('is one of two at most', () => {
    expect(call('garbage', 220, 300)).toMatchObject({ state: 'comes' });
    expect(call('garbage', 380, 460)).toMatchObject({ state: 'comes' });
    expect(call('garbage', 220, 140)).toMatchObject({ state: 'full' });
  });
});

it('does nothing in the years before today', () => {
  t.env = { ...t.env, today: undefined };
  for (const kind of ['accident', 'repair', 'garbage'] as const)
    expect(call(kind, 220, 300)).toMatchObject({ state: 'none' });
});
