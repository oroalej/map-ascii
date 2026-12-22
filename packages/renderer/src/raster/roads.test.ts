import { describe, expect, it } from 'vitest';
import {
  ROAD_CODE,
  ROAD_DESIGN,
  ROAD_STRIDE,
  RoadLine,
  RoadRank,
  RoadShape,
  type RoadMesh,
} from './road-records';
import { RoadBuilder, roadLine, roadRank, roundStrip, type RoadLineInput } from './roads';

type Point = { x: number; y: number };
const p = (x: number, y: number): Point => ({ x, y });
const line = (points: Point[], more: Partial<RoadLineInput> = {}): RoadLineInput => ({
  points,
  width: 8,
  rank: RoadRank.mid,
  oneway: false,
  tag: 0,
  ...more,
});

/** One unit a meter, in a tile wide enough that nothing is cut at its edge. */
const build = (lines: RoadLineInput[], marks: Parameters<RoadBuilder['mark']>[0][] = []) => {
  const roads = new RoadBuilder();
  lines.forEach((l) => roads.line(l));
  marks.forEach((m) => roads.mark(m));
  return { mesh: roads.finish(1, 1000), roads };
};
const records = ({ records: r }: RoadMesh) =>
  Array.from({ length: r.length / ROAD_STRIDE }, (_, i) => {
    const [ax, ay, bx, by, half, halfEnd, code, along, from, to] = r.slice(
      i * ROAD_STRIDE,
      (i + 1) * ROAD_STRIDE,
    ) as unknown as number[];
    return {
      a: p(ax!, ay!),
      b: p(bx!, by!),
      half: half!,
      halfEnd: halfEnd!,
      shape: code! & 7,
      rank: (code! >> ROAD_CODE.rank) & 3,
      line: (code! >> ROAD_CODE.line) & 3,
      edged: code! >> ROAD_CODE.edged === 1,
      along: along!,
      paint: [from!, to!],
    };
  });
const of = (mesh: RoadMesh, shape: number) => records(mesh).filter((r) => r.shape === shape);

describe('road records', () => {
  it('carries the dashes on from one segment to the next', () => {
    const { mesh } = build([line([p(100, 100), p(130, 100), p(170, 100)])]);
    const [first, second] = of(mesh, RoadShape.carriageway);
    expect(first).toMatchObject({ along: 0, half: 4, halfEnd: 4, paint: [0, 30], edged: true });
    expect(second).toMatchObject({ along: 30, paint: [0, 40] });
    // A bend of one street isn't a junction, and one this straight has no corner to round.
    expect(records(mesh)).toHaveLength(2);
  });

  it('keeps the middle paint out of a junction, but not out of a driveway', () => {
    const through = line([p(100, 100), p(200, 100), p(300, 100)]);
    const paint = (rank: RoadRank) =>
      of(build([through, line([p(200, 100), p(200, 200)], { rank })]).mesh, RoadShape.carriageway)
        .slice(0, 2)
        .map((r) => r.paint);
    const reach = 4 + ROAD_DESIGN.clearance;
    expect(paint(RoadRank.mid)).toEqual([
      [0, 100 - reach],
      [reach, 100],
    ]);
    expect(paint(RoadRank.service)).toEqual([
      [0, 100],
      [0, 100],
    ]);
  });

  it('rounds the corners between streets, inside the ground between them', () => {
    const { mesh, roads } = build([
      line([p(100, 100), p(200, 100), p(300, 100)]),
      line([p(200, 100), p(200, 200)]),
    ]);
    const corners = of(mesh, RoadShape.corner);
    expect(corners).toHaveLength(2);
    for (const { a, b, half } of corners) {
      // The two edges meet 4 m out from each middle, and the arc touches both.
      expect([Math.abs(a.x - 200), a.y]).toEqual([4, 104]);
      expect(half).toBeCloseTo(ROAD_DESIGN.corner[RoadRank.mid]);
      expect(b.y - 104).toBeCloseTo(half);
      expect(Math.abs(b.x - 200) - 4).toBeCloseTo(half);
    }
    const fans: (readonly Point[])[] = [];
    roads.outlines(1, (points) => fans.push(points));
    // The cells' street reaches as far as the ribbon's and no farther.
    const arcs = fans.slice(-2);
    for (const fan of arcs)
      for (const q of fan.slice(1)) {
        const center = corners.find((c) => Math.sign(c.b.x - 200) === Math.sign(q.x - 200))!.b;
        expect(Math.hypot(q.x - center.x, q.y - center.y)).toBeCloseTo(4);
      }
  });

  it('joins a side street whose shared point was simplified away', () => {
    const { mesh } = build([line([p(100, 100), p(300, 100)]), line([p(200, 102), p(200, 200)])]);
    expect(of(mesh, RoadShape.carriageway)).toHaveLength(3);
    expect(of(mesh, RoadShape.corner)).toHaveLength(2);
  });

  it('widens a street into the wider one it becomes', () => {
    const { mesh } = build([
      line([p(100, 100), p(200, 100)], { width: 6 }),
      line([p(200, 100), p(300, 100)], { width: 10 }),
    ]);
    const [own, widening, wide] = of(mesh, RoadShape.carriageway);
    expect(own).toMatchObject({ half: 3, halfEnd: 3 });
    expect(widening).toMatchObject({ half: 3, halfEnd: 5, b: p(200, 100) });
    expect(widening!.a.x).toBeCloseTo(200 - ROAD_DESIGN.taper);
    expect(wide).toMatchObject({ half: 5, halfEnd: 5 });
  });

  it('stops the paint at crosswalks, and draws them across the street', () => {
    const { mesh } = build(
      [line([p(100, 100), p(200, 100)])],
      [{ shape: RoadShape.crosswalk, at: p(150, 100), bearing: 90, width: 8 }],
    );
    const roads = of(mesh, RoadShape.carriageway);
    // The street twice, a stretch of paint each.
    expect(roads.map((r) => r.paint[0])).toEqual([0, expect.closeTo(52.6)]);
    expect(roads[0]!.paint[1]).toBeCloseTo(47.4);
    const [zebra] = of(mesh, RoadShape.crosswalk);
    expect(zebra!.b.x - zebra!.a.x).toBeCloseTo(ROAD_DESIGN.crosswalk);
    expect(zebra!.half).toBe(4);
  });

  it('paints only its own tile, whose neighbour counts its dashes from another end', () => {
    const roads = new RoadBuilder();
    roads.line(line([p(-50, 50), p(150, 50)]));
    const [record] = records(roads.finish(1, 100));
    expect(record!.a.x).toBe(-50);
    expect(record!.paint).toEqual([50, 150]);
  });

  it('ranks streets and picks their paint', () => {
    expect(roadRank('road_minor', 'highway=service')).toBe(RoadRank.service);
    expect(roadRank('road_minor', 'highway=residential')).toBe(RoadRank.minor);
    expect(roadRank('road_mid', 'highway=secondary')).toBe(RoadRank.mid);
    expect(roadRank('road_major', 'highway=trunk')).toBe(RoadRank.major);
    const at = (rank: RoadRank, width: number, oneway = false) => roadLine({ rank, width, oneway });
    expect(at(RoadRank.minor, 8)).toBe(RoadLine.none);
    expect(at(RoadRank.mid, 8)).toBe(RoadLine.dashed);
    expect(at(RoadRank.mid, 10)).toBe(RoadLine.solid);
    expect(at(RoadRank.major, 8)).toBe(RoadLine.solid);
    expect(at(RoadRank.major, 8, true)).toBe(RoadLine.dashed);
    expect(at(RoadRank.major, 12, true)).toBe(RoadLine.lanes);
    expect(at(RoadRank.major, 3.2)).toBe(RoadLine.none);
  });
});

it('closes the cells’ strip on the outside of a bend', () => {
  const fans: (readonly Point[])[] = [];
  roundStrip([p(0, 0), p(10, 0), p(10, 10)], [2, 2, 2], (points) => fans.push(points));
  // Two quads, two round ends and the wedge between them.
  expect(fans).toHaveLength(5);
  const wedge = fans.find((f) => f[0]!.x === 10 && f[0]!.y === 0 && f.length > 3)!;
  for (const q of wedge.slice(1)) {
    expect(Math.hypot(q.x - 10, q.y)).toBeCloseTo(2);
    expect(q.x).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(q.y).toBeLessThanOrEqual(1e-9);
  }
});

describe('a wide street ending on a narrower one', () => {
  it('narrows inside that street, so its round end stays within the far kerb', () => {
    const { mesh, roads } = build([
      line([p(500, 300), p(500, 700)], { width: 8 }),
      line([p(500, 500), p(700, 500)], { width: 14, rank: RoadRank.major }),
    ]);
    const side = of(mesh, RoadShape.carriageway).filter((r) => r.a.y === r.b.y);
    expect(side[0]).toMatchObject({ a: p(500, 500), b: p(504, 500), half: 4, halfEnd: 7 });
    expect(side[1]).toMatchObject({ a: p(504, 500), half: 7, halfEnd: 7, along: 4 });
    // The cells' outline agrees.
    const west: number[] = [];
    roads.outlines(1, (points) => west.push(...points.map((q) => q.x)));
    expect(Math.min(...west)).toBeCloseTo(496);
  });

  it('leaves streets alone that are no wider, or that carry on', () => {
    const { mesh } = build([
      line([p(500, 300), p(500, 700)], { width: 14 }),
      line([p(500, 500), p(700, 500)], { width: 8 }),
    ]);
    const side = of(mesh, RoadShape.carriageway).filter((r) => r.a.y === r.b.y);
    expect(side).toHaveLength(1);
    expect(side[0]).toMatchObject({ half: 4, halfEnd: 4 });
  });
});

describe('railway tracks', () => {
  const track = (...lines: Point[][]) => {
    const roads = new RoadBuilder();
    lines.forEach((l) => roads.rail(l));
    return roads.finish(1, 1000);
  };

  it('come after the streets, counted apart', () => {
    const roads = new RoadBuilder();
    roads.rail([p(10, 10), p(20, 10)]);
    roads.line(line([p(100, 100), p(130, 100)]));
    const mesh = roads.finish(1, 1000);
    expect(mesh.rails).toBe(1);
    expect(records(mesh).map((r) => r.shape)).toEqual([RoadShape.carriageway, RoadShape.rail]);
  });

  it('share a mitre where they bend, in one line or from one line to the next', () => {
    const bend = [p(100, 100), p(200, 100), p(300, 150)];
    const half = Math.tan(Math.atan2(50, 100) / 2);
    for (const mesh of [
      track(bend),
      track(bend.slice(0, 2), bend.slice(1)),
      track(bend.slice(0, 2), bend.slice(1).reverse()),
    ]) {
      const [first, second] = of(mesh, RoadShape.rail);
      expect(first!.half).toBe(0);
      expect(first!.halfEnd).toBeCloseTo(half, 5);
      // The same bend, seen from the other way round when the line runs back.
      const turned = second!.a.x === 300;
      expect(turned ? second!.halfEnd : second!.half).toBeCloseTo(turned ? -half : half, 5);
    }
  });

  it('stop at the tile’s edge, where the next tile’s carry on', () => {
    const [only, ...rest] = of(track([p(-100, 50), p(100, 50)]), RoadShape.rail);
    expect(rest).toHaveLength(0);
    expect(only).toMatchObject({ a: p(0, 50), b: p(100, 50), along: 100 });
  });
});
