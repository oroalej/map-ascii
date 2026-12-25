import { describe, expect, it } from 'vitest';
import {
  ROAD_CODE,
  ROAD_DESIGN,
  ROAD_STRIDE,
  roadCode,
  RoadLine,
  RoadRank,
  RoadShape,
  type RoadMesh,
} from './road-records';
import { FILLET, laneLayout } from '../life/config';
import { MARK_CODE } from '../shaders/drawings/streets';
import { curvePose, fillet } from '../life/curves';
import { bendRoads, buildingsNear, onSegment, restoreJoints } from './road-lines';
import { RoadBuilder, roadPaint, roadRank, roundStrip, type RoadLineInput } from './roads';

type Point = { x: number; y: number };
const p = (x: number, y: number): Point => ({ x, y });
type Line = Omit<RoadLineInput, 'bends'>;
const line = (points: Point[], more: Partial<Line> = {}): Line => ({
  points,
  width: 8,
  rank: RoadRank.mid,
  oneway: false,
  tag: 0,
  ...more,
});

/** The streets as the tile gives them to the builder (raster/geometry.ts), one unit a meter. */
const add = (roads: RoadBuilder, lines: Line[]) =>
  bendRoads(restoreJoints(lines.map((l) => l.points)), 1).forEach((path, i) =>
    roads.line({ ...lines[i]!, ...path }),
  );
/** In a tile wide enough that nothing is cut at its edge. */
const build = (lines: Line[], marks: Parameters<RoadBuilder['mark']>[0][] = []) => {
  const roads = new RoadBuilder();
  add(roads, lines);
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
      edged: ((code! >> ROAD_CODE.edged) & 1) === 1,
      lanes: ((code! >> ROAD_CODE.lanes) & 7) + 1,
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

  describe('at a corner', () => {
    const through = line([p(100, 100), p(200, 100), p(300, 100)]);
    const drive = line([p(200, 100), p(200, 200)], { rank: RoadRank.service });
    const corners = (lines: Line[], buildings: Point[][] = [], extent = 1000) => {
      const roads = new RoadBuilder();
      add(roads, lines);
      const near = buildingsNear(
        buildings.map((ring) => [ring]),
        0.1,
      );
      return of(roads.finish(1, extent, near), RoadShape.corner);
    };
    const house = (x: number, y: number, size: number) => [
      ...[p(x, y), p(x + size, y), p(x + size, y + size), p(x, y + size), p(x, y)],
    ];

    it('makes room for vehicles, but not in a building', () => {
      const radii = (...buildings: Point[][]) =>
        corners([through, drive], buildings).map(({ half }) => half);
      const least = ROAD_DESIGN.corner[RoadRank.service],
        wide = ROAD_DESIGN.wideCorner;
      expect(FILLET.kerbM).toBeLessThanOrEqual(wide);
      expect(radii()).toEqual([wide, wide]);
      expect(radii(house(230, 130, 10))).toEqual([wide, wide]);
      // The kerbs meet at 204, 104, which this house comes 0.85 m from.
      const [far, beside] = radii(house(204.6, 104.6, 10)).sort((a, b) => b - a);
      expect(far).toBe(wide);
      expect(beside).toBeGreaterThan(least);
      expect(beside! * (Math.SQRT2 - 1)).toBeLessThan(0.85);
      // One that the least corner touches changes nothing.
      expect(Math.min(...radii(house(204.1, 104.1, 10)))).toBe(least);
    });

    it('follows traffic through a gentle turn', () => {
      const angle = Math.PI / 6;
      const bent = p(200 + 100 * Math.cos(angle), 100 + 100 * Math.sin(angle));
      const side = p(200, 0);
      const { a, half } = corners([
        line([p(100, 100), p(200, 100), bent]),
        line([p(200, 100), side], { rank: RoadRank.service }),
      ]).reduce((x, y) => (x.half > y.half ? x : y));
      expect(a.y).toBeGreaterThan(100);
      expect(half).toBe(ROAD_DESIGN.gentleCorner);
    });

    it('is drawn by the tile it is in', () => {
      expect(corners([through, drive], [], 203)).toHaveLength(1);
      expect(corners([through, drive], [], 100)).toHaveLength(0);
    });

    it('is as round by the tile’s border, where the archive gives a street a point', () => {
      const cut = line([p(3990, 100), p(4090, 100), p(4096, 100), p(4176, 100)]);
      const side = line([p(4090, 100), p(4090, 200)], { rank: RoadRank.service });
      const [one, other] = corners([cut, side], [], 4096).map(({ half }) => half);
      expect(one).toBe(ROAD_DESIGN.wideCorner);
      expect(other).toBe(one);
    });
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

  it('lays a hump across the street, and stops the paint for it', () => {
    const { mesh } = build(
      [line([p(100, 100), p(200, 100)])],
      [{ shape: RoadShape.hump, at: p(150, 100), bearing: 90, width: 6 }],
    );
    const [hump] = of(mesh, RoadShape.hump);
    expect(hump!.b.x - hump!.a.x).toBeCloseTo(ROAD_DESIGN.hump);
    expect(hump!.half).toBe(3);
    expect(of(mesh, RoadShape.carriageway)[0]!.paint[1]).toBeCloseTo(
      50 - ROAD_DESIGN.clear[RoadShape.hump]!,
    );
  });

  it('paints only its own tile, whose neighbour counts its dashes from another end', () => {
    const roads = new RoadBuilder();
    add(roads, [line([p(-50, 50), p(150, 50)])]);
    const [record] = records(roads.finish(1, 100));
    // Half its width past the edge, still counting from its own end.
    expect(record).toMatchObject({ a: p(-4, 50), b: p(104, 50), along: 46 });
    expect(record!.paint.map((at) => record!.along + at)).toEqual([50, 150]);
  });

  it('ranks streets and picks their paint', () => {
    expect(roadRank('road_minor', 'highway=service')).toBe(RoadRank.service);
    expect(roadRank('road_minor', 'highway=residential')).toBe(RoadRank.minor);
    expect(roadRank('road_mid', 'highway=secondary')).toBe(RoadRank.mid);
    expect(roadRank('road_major', 'highway=trunk')).toBe(RoadRank.major);
    const at = (rank: RoadRank, width: number, oneway = false) =>
      roadPaint({ rank, width, oneway }).line;
    expect(at(RoadRank.minor, 8)).toBe(RoadLine.none);
    expect(at(RoadRank.mid, 8)).toBe(RoadLine.dashed);
    expect(at(RoadRank.mid, 10)).toBe(RoadLine.solid);
    expect(at(RoadRank.major, 8)).toBe(RoadLine.solid);
    expect(at(RoadRank.major, 8, true)).toBe(RoadLine.dashed);
    expect(at(RoadRank.major, 12, true)).toBe(RoadLine.dashed);
    expect(at(RoadRank.major, 3.2)).toBe(RoadLine.none);
  });

  // Width, lanes one way of a two-way street, lanes of a one-way one.
  it.each([
    [3.2, 1, 1],
    [4, 1, 1],
    [5, 1, 2],
    [6, 1, 2],
    [6.4, 1, 2],
    [8, 1, 2],
    [9, 1, 3],
    [10, 2, 3],
    [12, 2, 4],
    [14, 2, 4],
  ])('paints the lanes that the traffic drives in on a street of %s m', (width, each, all) => {
    expect(laneLayout(width).count).toBe(each);
    expect(laneLayout(width, 1).count).toBe(all);
    const mesh = (oneway: boolean) => {
      const street = { ...line([p(100, 100), p(160, 100)]), rank: RoadRank.major, width, oneway };
      return of(build([street]).mesh, RoadShape.carriageway)[0]!;
    };
    const painted = width >= 5;
    expect(mesh(false)).toMatchObject(
      painted ? { line: RoadLine.solid, lanes: each } : { line: RoadLine.none },
    );
    expect(mesh(true)).toMatchObject(
      painted ? { line: RoadLine.dashed, lanes: all } : { line: RoadLine.none },
    );
  });

  it('never takes a street for one of the marks that share its shader', () => {
    const [longest] = [...Array(32).keys()].map((lanes) =>
      roadCode(RoadShape.rail, RoadRank.major, RoadLine.solid, true, 32 - lanes),
    );
    expect(longest).toBeLessThan(MARK_CODE);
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

describe('a bend in a street', () => {
  const corner = [p(300, 300), p(500, 300), p(500, 500)];
  /** What the street's records run through. */
  const drawn = (mesh: RoadMesh) => {
    const all = of(mesh, RoadShape.carriageway);
    return [all[0]!.a, ...all.map((r) => r.b)];
  };
  const off = (q: Point, points: readonly Point[]) =>
    Math.min(...points.slice(1).map((b, i) => onSegment(q, points[i]!, b).off));

  it('is the curve that a vehicle takes through it, with no corner to round', () => {
    const { mesh, roads } = build([line(corner)]);
    const points = drawn(mesh);
    const reach = 10;
    const curve = fillet(500, 300, 1, 0, 0, 1, reach, 1)!;
    for (let share = -1; share <= 1; share += 0.1) {
      const at = curvePose(curve, share * reach, { x: 0, y: 0, hx: 0, hy: 0 });
      expect(off(at, points)).toBeLessThan(0.1);
    }
    // It leaves the straights along them.
    expect(points[1]!.y).toBeCloseTo(300);
    expect(points.at(-2)!.x).toBeCloseTo(500);
    expect(of(mesh, RoadShape.corner)).toHaveLength(0);
    // The cells' street follows the same line.
    const fans: (readonly Point[])[] = [];
    roads.outlines(1, (fan) => fans.push(fan));
    for (const q of fans.flat()) expect(off(q, points)).toBeLessThan(4.001);
  });

  it('is one curve where a street only goes on as another', () => {
    const { mesh } = build([line(corner.slice(0, 2)), line(corner.slice(1), { width: 6 })]);
    const all = of(mesh, RoadShape.carriageway);
    expect(of(mesh, RoadShape.corner)).toHaveLength(0);
    // Both reach the middle of the bend, as wide as each other and with their paint.
    const at = all.findIndex((r) => r.along === 0 && r.a.x !== 300);
    expect(all[at]!.a).toEqual(all[at - 1]!.b);
    expect(all[at]!.half).toBe(4);
    expect(all.at(-1)!.halfEnd).toBe(3);
    expect(all[at - 1]!.halfEnd).toBe(4);
    for (const r of all) expect(r.paint[1]).toBeGreaterThan(r.paint[0]!);
    expect(all.some((r) => r.a.x === 500 && r.a.y === 300)).toBe(false);
  });

  it('keeps its place where a side street meets it', () => {
    const { mesh } = build([line(corner), line([p(500, 300), p(700, 300)])]);
    expect(of(mesh, RoadShape.carriageway).map((r) => [r.a, r.b])).toEqual([
      [p(300, 300), p(500, 300)],
      [p(500, 300), p(500, 500)],
      [p(500, 300), p(700, 300)],
    ]);
    expect(of(mesh, RoadShape.corner)).toHaveLength(2);
  });

  it('leaves room for itself where it starts right after a junction', () => {
    const near = (turn: Point[]) => {
      const { mesh } = build([
        line([p(300, 300), p(500, 300), ...turn]),
        line([p(500, 300), p(500, 500)]),
      ]);
      return of(mesh, RoadShape.corner).find((r) => r.b.x > 500)!;
    };
    // The kerb's corner ends where the street begins to bend away from it.
    const curved = near([p(512, 300), p(512, 100)]),
      open = near([p(700, 300)]);
    expect(open.half).toBeCloseTo(ROAD_DESIGN.corner[RoadRank.mid]);
    expect(curved.half).toBeLessThan(open.half);
    expect(curved.a.x + curved.half).toBeLessThan(512 - 3);
  });

  it('carries its widths and its paint’s gaps along the curve', () => {
    const { mesh } = build(
      [line(corner), line([p(500, 500), p(500, 700)], { width: 12 })],
      [{ shape: RoadShape.crosswalk, at: p(500, 310), bearing: 180, width: 8 }],
    );
    const street = of(mesh, RoadShape.carriageway).filter((r) => r.a.y < 500);
    // It widens only at the end, past its bend.
    const widening = street.find((r) => r.halfEnd !== r.half)!;
    expect(widening.a.y).toBeCloseTo(500 - ROAD_DESIGN.taper);
    expect(widening).toMatchObject({ b: p(500, 500), half: 4, halfEnd: 6 });
    // Where the paint is, in the world: none of it by the crosswalk, whatever the curve cut off.
    const { clear } = ROAD_DESIGN;
    const painted = street.flatMap(({ a, b, paint: [from, to] }) => {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const point = (at: number) =>
        p(a.x + ((b.x - a.x) * at) / length, a.y + ((b.y - a.y) * at) / length);
      return to! > from! ? [point(from!), point(to!)] : [];
    });
    const away = painted.map((q) => Math.hypot(q.x - 500, q.y - 310));
    expect(Math.min(...away)).toBeCloseTo(clear[RoadShape.crosswalk]!, 0);
    expect(painted.some((q) => q.y > 310)).toBe(true);
    expect(painted.some((q) => q.y < 310)).toBe(true);
  });

  it('is drawn by its own tile, up to half a width past its edge', () => {
    // A bend just past the edge of one tile, which only sees it cut short by the archive.
    const EXTENT = 4096;
    const whole = [p(3700, 2000), p(4096, 2000), p(4150, 2000), p(4150, 2600)];
    const west = new RoadBuilder(),
      east = new RoadBuilder();
    add(west, [line([...whole.slice(0, 3), p(4150, 2040), p(4176, 2040)])]);
    add(east, [line(whole.slice(1).map(({ x, y }) => p(x - EXTENT, y)))]);
    const reach = (roads: RoadBuilder) =>
      of(roads.finish(1, EXTENT), RoadShape.carriageway).flatMap((r) => [r.a.x, r.b.x]);
    expect(Math.max(...reach(west))).toBe(EXTENT + 4);
    expect(Math.min(...reach(east))).toBe(0);
  });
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
    add(roads, [line([p(100, 100), p(130, 100)])]);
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
