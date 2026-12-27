import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lngLatToTile } from '../raster/tile-space';
import { activityLevels } from './config';
import { LifeLine } from './geometry';
import type { Order, OrderKind } from './orders';
import type { VisibleAgent } from './simulate';
import { at, grid, home, homePm, serviceTown, type House, type Streets } from './testing/service';

/** Blocks of 160 m with houses all along the rows, whose garages look onto the street. */
const ROWS = [140, 300, 460],
  HOUSES: House[] = ROWS.flatMap((row) =>
    Array.from({ length: 30 }, (_, i) => 60 + 16 * i).flatMap((x): House[] =>
      ROWS.some((column) => Math.abs(x + 5 - column) < 16)
        ? []
        : [
            [x, row + 10, 10, 9],
            [x, row - 19, 10, 9],
          ],
    ),
  );
/** A railway that crosses all the columns between two of the rows. */
const RAIL: Streets = [{ id: 'rail', points: [[-20, 380], [620, 380]], width: 3, kind: LifeLine.rail }]; // prettier-ignore

let t: ReturnType<typeof serviceTown>;
let seen: Set<string>, ids: number;
const receipts = () => t.world.orders?.receipts ?? [];
/** Somebody clicks there, m from the corner; it is sent along until it is answered. */
function call(kind: OrderKind, x: number, y: number) {
  const order: Order = { id: ++ids, kind, at: at([x, y]) };
  t.acts = { orders: [order] };
  t.until(() => receipts().some(({ id }) => id === order.id), 30);
  const receipt = receipts().find(({ id }) => id === order.id);
  t.acts = undefined;
  t.step();
  return receipt;
}
const drawn = () => t.world.visible(18, activityLevels(1), at([300, 300]));
/** Whether something shows sooner or later, looked for twice a second. */
function shows(what: (agents: VisibleAgent[]) => boolean, seconds: number) {
  let next = 0,
    done = false;
  const took = t.until(
    () => done,
    seconds,
    0.1,
    () => {
      if ((next += 0.1) < 0.5) return;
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
  t = serviceTown([...grid(-20, 620, 160), ...RAIL], [100, 100, 500, 500], undefined, HOUSES);
  t.env = { rain: 0, minutes: 23 * 60, today: 20_000 };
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
