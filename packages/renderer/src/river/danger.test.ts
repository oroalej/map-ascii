import { expect, it } from 'vitest';
import { Bystanders } from '../life/bystander';
import type { VisibleAgent } from '../life/simulate';
import type { LngLat } from '../wildlife/scene';
import { dangerAt } from './danger';
import type { Way } from './ways';

const PER_LAT = 1 / 111_320,
  PER_LNG = PER_LAT / Math.cos((13.62 * Math.PI) / 180);
const place = (x: number, y: number): LngLat => [123.19 + x * PER_LNG, 13.62 - y * PER_LAT];
const WAY: Way = {
  ...{ seed: 7, start: 0 },
  steps: Array.from({ length: 20 }, (_, i) => ({
    ...{ at: place(i * 9, 0), east: 1, south: 0, along: i * 9 },
    ...{ left: 12, right: 20, share: 0 },
  })),
};
const person = (x: number, y: number, over: Partial<VisibleAgent> = {}) => {
  const [lng, lat] = place(x, y);
  return { kind: 'person', lng, lat, ...over } as VisibleAgent;
};
const bounds = [...place(-50, 60), ...place(200, -60)] as unknown as [number, number, number, number]; // prettier-ignore
const none = { beside: () => undefined };
const by = (agents: VisibleAgent[], wild = 1, creeks: Parameters<typeof dangerAt>[0]['creeks'] = none) =>
  dangerAt({ agents, bounds, creeks, ways: [WAY], wild }, 1); // prettier-ignore

it('finds whoever is on the bank of a wild river, on either side of it', () => {
  expect(by([person(50, -14)])).toBeDefined();
  expect(by([person(50, 24)])).toBeDefined();
  // Out of reach of it, on the bridge, or in a car or a boat.
  expect(by([person(50, -24), person(50, 32), person(50, 0)])).toBeUndefined();
  expect(by([person(50, -14, { vehicle: 'car' }), person(50, 24, { aboard: true })])).toBeUndefined(); // prettier-ignore
  expect(by([person(-300, -14)])).toBeUndefined();
});

it('has the one on the bank notice it, not whoever stands on the bridge', () => {
  const [bridge, bank] = [person(54, 2), person(50, 26)];
  const [lng, lat] = by([bridge, bank])!;
  const people = [bridge, bank].map((agent) => ({ owner: agent, agent }));
  const found = new Bystanders().near({ kind: 'torrent', lng, lat }, people, 100);
  expect(found[0]!.agent).toBe(bank);
  // And the water is on the side of the river.
  expect(lat).toBeGreaterThan(bank.lat);
});
it('minds no river that is not wild, but any creek in flood', () => {
  expect(by([person(50, -14)], 0.1)).toBeUndefined();
  const at = place(50, 30);
  const [lng, lat] = by([person(50, 34)], 0, { beside: () => ({ at, away: 2 }) })!;
  expect([lng, lat]).toEqual([expect.closeTo(at[0], 6), expect.closeTo(place(50, 33)[1], 6)]);
  expect(by([], 1)).toBeUndefined();
});
