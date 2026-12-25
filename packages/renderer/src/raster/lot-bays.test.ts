import { expect, it } from 'vitest';
import { BAY, bayPlaces } from './lot-bays';
import { bendRoads, onSegment } from './road-lines';
import { ROAD_STRIDE, RoadRank, RoadShape } from './road-records';
import { RoadBuilder } from './roads';

const p = (x: number, y: number) => ({ x, y });
const UNIT_M = 0.15;

/** How many bays along its street the paint has a place on it, by the road records it is drawn from. */
function painted(records: Float32Array, at: { x: number; y: number }): number {
  let best = { off: Infinity, bay: 0 };
  for (let i = 0; i < records.length; i += ROAD_STRIDE) {
    const [ax, ay, bx, by, , , code, start] = records.slice(i, i + ROAD_STRIDE) as unknown as [
      ...[number, number, number, number, number, number, number, number],
    ];
    if ((code & 7) !== RoadShape.carriageway) continue;
    const { t, off } = onSegment(at, p(ax, ay), p(bx, by));
    const along = start + t * Math.hypot(bx - ax, by - ay) * UNIT_M;
    if (off < best.off) best = { off, bay: along / BAY.width };
  }
  expect(best.off).toBeLessThan(0.5);
  return best.bay;
}

it('puts bays between the lines that are painted beside a street, past its bends too', () => {
  const lines = [
    [p(300, 900), p(1100, 900), p(1100, 1500), p(1500, 1800)],
    [p(1100, 900), p(1700, 850)],
  ];
  const paths = bendRoads(lines, UNIT_M);
  const roads = new RoadBuilder();
  for (const path of paths)
    roads.line({ ...path, width: 6, rank: RoadRank.service, oneway: false, tag: 0 });
  const { records } = roads.finish(UNIT_M, 4096);
  // Two bends, one of them where another street joins, which keeps its corner.
  expect(paths[0]!.bends.filter(Boolean)).toHaveLength(1);
  for (const path of paths) {
    const places = bayPlaces(path, UNIT_M);
    expect(places.length).toBeGreaterThan(20);
    let from = 0;
    const { points } = path;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      for (const place of places) {
        if (place < from || place >= from + length) continue;
        const t = (place - from) / length;
        const bay = painted(records, p(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
        expect(Math.abs(bay - Math.round(bay))).toBeLessThan(0.02);
      }
      from += length;
    }
  }
});

it('leaves out where a street curves, and has nothing to say of none', () => {
  const [path] = bendRoads([[p(100, 100), p(700, 100), p(700, 700)]], UNIT_M);
  const { curve } = path!.bends[1]!;
  const places = bayPlaces(path!, UNIT_M);
  expect(places.some((at) => at > 600 - curve.before && at < 600 + curve.after)).toBe(false);
  expect(places.some((at) => at > 600 + curve.after)).toBe(true);
  expect(bayPlaces({ points: [p(3, 3)], bends: [undefined] }, UNIT_M)).toEqual([]);
});
