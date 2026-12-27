import { beforeEach, describe, expect, it } from 'vitest';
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
    0.05,
    () => {
      if ((next += 0.05) < 0.5) return;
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
    const gone = (agents: VisibleAgent[]) => !agents.some(({ wreck, vehicle }) => wreck || vehicle === 'towtruck'); // prettier-ignore
    expect(shows(gone, 240)).toBeLessThan(240);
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
});

it('does nothing in the years before today', () => {
  t.env = { ...t.env, today: undefined };
  for (const kind of ['accident', 'repair', 'garbage'] as const)
    expect(call(kind, 220, 300)).toMatchObject({ state: 'none' });
});
