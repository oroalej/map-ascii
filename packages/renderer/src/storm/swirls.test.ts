import { expect, it, vi } from 'vitest';
import { LifeBuilder, LifeLine } from '../life/geometry';
import { skyAnchor } from '../life/sky';
import type { VisibleAgent } from '../life/simulate';
import { EXTENT, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { Pen } from '../touch/touches';
import type { SightScene } from './sights';
import { curlAt, drawFloat, drawSwirl, standingIn, SWIRLS, Swirls } from './swirls';

const tile = { z: 16, x: 55188, y: 30275 };
const unit = 1 / metersPerUnit(tile);
const at = (x: number, y: number) => ({ x: EXTENT / 2 + x * unit, y: EXTENT / 2 + y * unit });
const place = (x: number, y: number) => tileToLngLat(tile, at(x, y));
/** A street that runs east, 8 m wide, with a house right beside it and one far off. */
const life = (() => {
  const b = new LifeBuilder();
  b.line([at(-200, 0), at(200, 0)], LifeLine.roadMinor, 8);
  const house = (x: number, y: number) =>
    b.area('blocked', [[at(x, y), at(x + 12, y), at(x + 12, y - 9), at(x, y - 9), at(x, y)]]);
  house(20, -4.8);
  house(60, -30);
  return b.finish();
})();
const car = { ...agentAt(-20, 3), vehicle: 'car', parked: true } as VisibleAgent;
function agentAt(x: number, y: number) {
  const [lng, lat] = place(x, y);
  return { kind: 'vehicle', lng, lat };
}
const scene = (over: Partial<SightScene> = {}): SightScene => {
  const [lng, lat] = place(0, 0);
  const [west, south] = place(-60, 30);
  const [east, north] = place(60, -30);
  return {
    ...{ now: 0, time: 0, dt: 0.1, night: 0, lively: true, storm: true, rain: 1, level: 1 },
    ...{ camera: { lng, lat, zoom: 19.8 }, bounds: [west, south, east, north] },
    ...{ depth: () => 0.3, flow: () => ({ way: [1, 0], pace: 1.5, aside: 0 }) },
    ...{ wind: null, gustOffset: [0, 0], anchor: skyAnchor([123, 13, 124, 14]) },
    ...{ streets: () => [{ tile, life }], agents: [car], ground: () => undefined },
    ...{ fixtures: () => [], roofPaints: () => [] },
    ...over,
  };
};

it('knows the corners of the houses that stand by a street, and no others', () => {
  const corners = standingIn({ tile, life });
  expect(corners).toHaveLength(2);
  expect(standingIn({ tile, life })).toBe(corners);
});

it('curls the water behind a corner and a parked car, only where it is deep and runs', () => {
  // The two corners are 12 m apart, and the car is on its own.
  expect(new Swirls().step(scene())).toHaveLength(2 * 3);
  for (const none of [
    { level: 0 },
    { lively: false },
    { depth: () => 0.05 },
    { flow: () => undefined },
    { flow: () => ({ way: [1, 0] as const, pace: 0.2, aside: 0 }) },
    { camera: { ...scene().camera, zoom: 18 } },
  ])
    expect(new Swirls().step(scene(none))).toEqual([]);
});

it('rushes to be heard, louder the faster it runs', () => {
  const force = (pace: number) => {
    const swirls = new Swirls();
    swirls.step(scene({ flow: () => ({ way: [1, 0], pace, aside: 0 }) }));
    return swirls.places[0]?.force;
  };
  // One that makes no sound would only be in the way of those that do.
  expect(force(0.6)).toBeUndefined();
  expect(force(2)).toBeGreaterThan(force(1.2)!);
  const swirls = new Swirls();
  swirls.step(scene());
  swirls.clear();
  expect(swirls.places).toEqual([]);
});

it('lets one curl go after the other, on either side by turns, and carries them off', () => {
  const one = { half: 0.5, seed: 4 };
  const [first, next] = [curlAt({ ...one, went: 6 }, 0), curlAt({ ...one, went: 6 }, 1)];
  expect(first.on - next.on).toBeCloseTo(SWIRLS.next);
  expect(Math.sign(first.right)).toBe(-Math.sign(next.right));
  expect(first.size).toBeGreaterThan(next.size);
  expect(curlAt({ ...one, went: 7 }, 0).on).toBeCloseTo(first.on + 1);
});

it('draws all of it down the street, and a bit of trash in the newest curl', () => {
  const marks: [number, number][] = [],
    keys: string[] = [];
  const pen: Pen = {
    ...{ age: 0, wide: 0.6, tall: 1, night: 0, bird: vi.fn() },
    mark: (_, across, down) => marks.push([across, down]),
    art: ({ key }, across) => {
      keys.push(key);
      expect(across).toBeGreaterThan(0);
    },
  };
  const [at, flow] = [place(0, 0), { way: [1, 0] as const, pace: 1.5, aside: 0 }];
  drawSwirl(pen, { at, flow, half: 0.5, seed: 4, went: 12 });
  expect(keys.length).toBeGreaterThan(0);
  // The water that piles up is on the other side.
  expect(marks.filter(([across]) => across < 0)).toHaveLength(3);
  marks.length = 0;
  for (let seed = 0; seed < 20; seed++) drawFloat(pen, { at, flow, half: 0.5, seed, went: 12 });
  expect(marks.length).toBeGreaterThan(8);
  expect(marks.length).toBeLessThan(20);
  expect(marks.every(([across]) => across > -1)).toBe(true);
});
