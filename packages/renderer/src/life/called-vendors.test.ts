import type { PeddlerConfig } from '@atlas/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { lngLatToTile } from '../raster/tile-space';
import { activityLevels } from './config';
import { CALLED_VENDOR, offHours, wayTo, whoComes } from './called-vendors';
import type { Order } from './orders';
import { peddlerConfig, peddlerWeather } from './testing/peddlers';
import { at, grid, home, homePm, serviceTown, type House } from './testing/service';

const sells = (id: string, from: number, to: number, more: Partial<PeddlerConfig> = {}) => ({
  ...{ ...peddlerConfig, id, label: id, lines: ['street' as const], serves: 'cup' as const },
  // Nobody comes by themselves.
  ...{ perTile: 0 as 1, hours: { from, to } },
  ...more,
});
const TAHO = sells('taho', 5, 11, { weather: { rain: 0.5 } });
const BALUT = sells('balut', 18, 2, { serves: 'egg', buyers: { who: 'adults', most: 3 } });
const ICES = sells('ices', 10, 17, { serves: 'cone', prop: 'box-cart', weather: { rain: 0 } });
const PAPERS = { ...sells('papers', 9, 16), serves: undefined } as unknown as PeddlerConfig;
const ALL = [TAHO, BALUT, ICES, PAPERS];

describe('who comes', () => {
  const first = (minutes: number, wet = false) =>
    Array.from(
      { length: 12 },
      (_, nth) => whoComes(ALL, { ...peddlerWeather, minutes, wet, rain: +wet }, nth)[0]!.id,
    );
  const sorts = (...args: Parameters<typeof first>) => [...new Set(first(...args))].sort();
  it('goes by the hour, and by who sells anything', () => {
    expect(sorts(8 * 60)).toEqual(['taho']);
    expect(sorts(10.5 * 60)).toEqual(['ices', 'taho']);
    expect(sorts(14 * 60)).toEqual(['ices']);
    expect(sorts(23 * 60)).toEqual(['balut']);
    expect(sorts(60)).toEqual(['balut']);
  });
  it('takes the nearest hour where nobody is out, so that somebody always comes', () => {
    expect([offHours(BALUT, 170), offHours(TAHO, 170), offHours(TAHO, 480)]).toEqual([50, 130, 0]);
    expect(sorts(2.5 * 60)).toEqual(['balut']);
    expect(sorts(4.5 * 60)).toEqual(['taho']);
  });
  it('would rather have one who sells in the rain, if it rains', () => {
    expect(sorts(10.5 * 60, true)).toEqual(['taho']);
    expect(sorts(14 * 60, true)).toEqual(['ices']);
  });
});

it('comes along the nearest stretch, from before a house and with some way to walk', () => {
  const route = (y: number, x0 = 0, x1 = 100) => ({
    ...{ a: { x: x0, y }, b: { x: x1, y }, hx: 1, hy: 0, length: x1 - x0, line: 0 },
    ...{ exitA: true, exitB: true, exitDistance: 0 },
  });
  const [near, far] = [route(10), route(30)];
  const way = wayTo([far, near], { x: 50, y: 0 }, ({ x }) => x > 70)!;
  expect(way.route).toBe(near);
  // It stops a little short, for the place with the most room a few steps on.
  expect(way.to).toBe(52);
  expect(way.from).toBeGreaterThan(70);
  expect(way.from - way.to).toBeLessThanOrEqual(CALLED_VENDOR.from[1]);
  expect(wayTo([route(80)], { x: 50, y: 0 }, () => true)).toBeUndefined();
  expect(wayTo([route(10, 48, 53)], { x: 50, y: 0 }, () => true)).toBeUndefined();
});

describe('a vendor who is called', () => {
  /** Houses set back from the street, with room for a walk before them. */
  const HOUSES: House[] = Array.from({ length: 24 }, (_, i): House => [70 + 18 * i, 314, 11, 9]);
  let t: ReturnType<typeof serviceTown>, ids: number;
  const receipts = () => t.world.orders?.receipts ?? [];
  const call = (x: number, y: number) => {
    const order: Order = { id: ++ids, kind: 'vendor', at: at([x, y]) };
    t.acts = { orders: [order] };
    t.until(() => receipts().some(({ id }) => id === order.id), 20);
    const receipt = receipts().find(({ id }) => id === order.id);
    t.acts = undefined;
    t.step();
    return receipt;
  };
  const owners = () => [...t.world.peddlers.values()].flatMap(({ owners }) => owners);
  const buying = () => [...t.world.tiles.values()].flatMap((l) => l.gatherers.filter((g) => g.buys)); // prettier-ignore
  const off = (place: readonly [number, number], x: number, y: number) => {
    const p = lngLatToTile(home, ...place);
    return Math.hypot(p.x / homePm - x, p.y / homePm - y);
  };
  beforeEach(() => {
    t = serviceTown(grid(-20, 620, 160), [100, 100, 500, 500], undefined, HOUSES);
    t.env = { rain: 0, minutes: 8 * 60, today: 20_000 };
    t.world.setPeddlers(ALL);
    ids = 0;
    t.step();
  });

  it('walks over from a house, calls there, sells to whoever comes out, and goes home', () => {
    expect(owners()).toEqual([]);
    const answer = call(220, 300)!;
    expect(answer).toMatchObject({ state: 'comes', followed: true });
    expect(off(answer.at!, 220, 300)).toBeLessThan(15);
    const [one] = owners();
    expect(one!.config.id).toBe('taho');
    const calls = one!.callToken;
    const walked = t.until(() => !!one!.stand?.ready, 60);
    expect(walked).toBeGreaterThan(5);
    expect(walked).toBeLessThan(40);
    t.step();
    expect(one!.callToken).toBeGreaterThan(calls);
    t.until(() => one!.stand!.served > 0, 60);
    expect(buying().length).toBeGreaterThan(0);
    const seen = t.world.visible(18, activityLevels(1), at([220, 300]));
    expect(seen.some(({ peddler }) => peddler?.id === 'taho')).toBe(true);
    t.until(() => !owners().length, 240);
    expect(owners()).toEqual([]);
    expect(buying()).toEqual([]);
  });

  it('says so once they are there', () => {
    t.acts = { orders: [{ id: 1, kind: 'vendor', at: at([220, 300]) }] };
    t.until(() => receipts()[0]?.state === 'comes', 20);
    expect(t.until(() => receipts()[0]?.state === 'here', 60)).toBeLessThan(40);
    expect(owners()[0]!.sent!.called).toBe(true);
  });

  it('has no more than so many come for clicks all at once', () => {
    const orders = Array.from({ length: 12 }, (_, i): Order => ({ id: ++ids, kind: 'vendor', at: at([120 + 25 * i, 300]) })); // prettier-ignore
    t.acts = { orders };
    let most = 0;
    for (let k = 0; k < 200; k++) {
      t.step();
      most = Math.max(most, owners().length);
    }
    expect(most).toBe(CALLED_VENDOR.most);
    const states = receipts().map(({ state }) => state);
    expect(states.filter((state) => state === 'full')).toHaveLength(12 - CALLED_VENDOR.most);
  });

  it('comes in the rain, but not in a storm, and no more than so many at a time', () => {
    t.env = { ...t.env, rain: 0.5 };
    expect(call(220, 300)!.state).toBe('comes');
    const [one] = owners();
    t.until(() => (one!.stand?.served ?? 0) > 0, 90);
    expect(one!.stand!.served).toBeGreaterThan(0);
    for (const x of [120, 260, 340]) expect(call(x, 300)!.state).toBe('comes');
    expect(call(400, 300)!.state).toBe('full');
    t.env = { ...t.env, windPreset: 'storm' };
    t.until(() => !owners().length, 200);
    expect(call(220, 300)!.state).toBe('none');
  });
});
