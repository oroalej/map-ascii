import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { onSegment } from './road-lines';
import {
  buildTileGeometry,
  createIdRegistry,
  metersPerUnit,
  type TileFeatureLike,
  type TilePoint,
} from './geometry';
import { lotAisles } from './lot-aisles';
import { insidePolygon } from './tile-space';

const tile = { z: 16, x: 55192, y: 30266 };
const perMeter = 1 / metersPerUnit(tile);
const p = (x: number, y: number): TilePoint => ({
  x: Math.round(x * perMeter),
  y: Math.round(y * perMeter),
});
type Properties = TileFeatureLike['properties'];
const feature = (type: 1 | 2 | 3, properties: Properties, points: TilePoint[]) => {
  const own = type === 3 ? [...points, points[0]!] : points;
  const feature: TileFeatureLike = { type, properties, loadGeometry: () => [own] };
  return { feature, rings: [own] };
};
const corners = [p(100, 100), p(180, 104), p(172, 150), p(100, 150)];
const lot = (points = corners) => feature(3, { class: 'parking', id: 'lot' }, points);
const street = (points = [p(186, 60), p(178, 200)], cls = 'road_minor') =>
  feature(2, { class: cls, id: `street/${cls}`, width: 6, kind: 'highway=residential' }, points);
const lane = (...rest: ReturnType<typeof feature>[]) =>
  lotAisles([lot()], [lot(), ...rest], 1 / perMeter)[0]?.rings[0];
const box = (x: number, y: number, w: number, h: number) => [
  ...[p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)],
];

it('runs in from the street, round the lot with room for bays at each side, and back out', () => {
  const [from, far, across, to] = lane(street())!;
  const [north, south] = [p(186, 60), p(178, 200)];
  for (const end of [from!, to!]) expect(onSegment(end, north, south).off).toBeLessThan(1);
  for (const corner of [far!, across!]) {
    expect(insidePolygon([corners], corner)).toBe(true);
    expect(corner.x / perMeter).toBeCloseTo(108, 0);
  }
  const between = Math.abs(far!.y - across!.y) / perMeter;
  expect(between).toBeGreaterThan(15.6);
  expect(between).toBeLessThan(50 - 16 + 0.5);
});

it('is a part of the lot, as a service street', () => {
  const [made] = lotAisles([lot()], [lot(), street()], 1 / perMeter);
  expect(made!.feature).toMatchObject({
    type: 2,
    properties: { id: 'lot', class: 'road_minor', kind: 'highway=service', width: 6 },
  });
});

it('takes the lesser street, and stops short of what is in the way', () => {
  const main = street([p(60, 94), p(190, 94)], 'road_major');
  const [from] = lane(main, street())!;
  expect(onSegment(from!, p(186, 60), p(178, 200)).off).toBeLessThan(1);
  const hut = feature(3, { class: 'building', height: 4 }, box(104, 104, 5, 5));
  const walk = feature(2, { class: 'path' }, [p(112, 90), p(112, 160)]);
  for (const thing of [hut, walk]) {
    const short = lane(street(), thing)!;
    expect(short[1]!.x / perMeter).toBeGreaterThan(112);
    expect(short[0]).toEqual(lane(street())![0]);
  }
});

it('goes round what is planted, and not through a court, a wood or a house', () => {
  const [plain, whole] = [lane(street())!, box(90, 90, 100, 70)];
  const bed = lane(street(), feature(3, { class: 'planting' }, box(104, 104, 5, 5)))!;
  expect(bed[1]!.x / perMeter).toBeGreaterThan(111);
  // The edge of the lane may touch one.
  const near = (m: number) =>
    lane(street(), feature(3, { class: 'shrubs' }, box(130, plain[0]!.y / perMeter + m, 4, 1)));
  expect(near(2.8)).toEqual(plain);
  expect(near(2)).not.toEqual(plain);
  const row = feature(2, { class: 'tree' }, [p(104, 108), p(170, 108)]);
  expect(lane(street(), row)).toBeUndefined();
  for (const className of ['trees', 'pitch', 'building'])
    expect(lane(street(), feature(3, { class: className, height: 4 }, whole))).toBeUndefined();
  // Grounds, and a fence round it all, are no such thing.
  for (const properties of [{ class: 'building' }, { class: 'barrier' }])
    expect(lane(street(), feature(3, properties, box(80, 50, 120, 170)))).toEqual(plain);
});

it('leaves a lot alone that has a lane, or no room or street for one', () => {
  expect(lane()).toBeUndefined();
  expect(lane(street([p(200, 60), p(200, 200)]))).toBeUndefined();
  // Its own lane; a wall along the front; a house in the middle.
  expect(lane(street(), street([p(182, 125), p(120, 125)]))).toBeUndefined();
  expect(
    lane(street(), feature(2, { class: 'barrier' }, [p(182, 90), p(174, 160)])),
  ).toBeUndefined();
  const house = feature(3, { class: 'building', height: 4 }, box(130, 104, 40, 44));
  expect(lane(street(), house)).toBeUndefined();
  const made = (points: TilePoint[]) =>
    lotAisles([lot(points)], [lot(points), street()], 1 / perMeter);
  // Too small, too narrow, not four sides, and cut by the edge of the tile.
  expect(made(box(150, 110, 30, 30))).toEqual([]);
  expect(made(box(100, 110, 80, 25))).toEqual([]);
  expect(made([...corners.slice(0, 3), p(130, 150), p(130, 130), p(100, 130)])).toEqual([]);
  expect(made([p(-10, 100), ...corners.slice(1, 3), p(-10, 150)])).toEqual([]);
});

it('joins the street in the finest tiles, for the traffic to take, where cars park by the hour', () => {
  const all = [lot().feature, street().feature];
  const layers = { all: { length: 2, extent: 4096, feature: (i: number) => all[i]! } };
  const built = (maxZoom: number, parking: boolean) =>
    buildTileGeometry(
      ...([layers, createIdRegistry(), tile, maxZoom] as const),
      ...([false, false, false, false, false, parking] as const),
    );
  const linesOf = (maxZoom: number, parking = true) => {
    const { life } = built(maxZoom, parking);
    return Array.from(life.kinds, (kind, line) => ({
      kind,
      points: Array.from({ length: life.starts[line + 1]! - life.starts[line]! }, (_, i) =>
        [0, 1].map((axis) => life.coords[(life.starts[line]! + i) * 2 + axis]!).join(),
      ),
    }));
  };
  expect(linesOf(17)).toHaveLength(1);
  // Any other city keeps the streets that it has.
  expect(linesOf(16, false)).toEqual(linesOf(17));
  expect(built(16, false).roads!.records.length).toBeLessThan(
    built(16, true).roads!.records.length,
  );
  const lines = linesOf(16);
  // The street in three pieces, and the lane from one joint to the other.
  expect(lines.map(({ kind }) => kind)).toEqual(Array(4).fill(LifeLine.roadMinor));
  const own = lines.find(({ points }) => points.length === 4)!;
  for (const end of [own.points[0]!, own.points.at(-1)!])
    expect(lines.filter(({ points }) => points.includes(end))).toHaveLength(3);
});
