/**
 * The road layer's geometry (roads.ts draws it): what a tile's centre lines and markings say
 * about its streets, one small record per shape. A shape is a rounded bar, or the corner between
 * two of them, and the shader works out how far inside it a pixel is, so bends are smooth and
 * joints need no triangles of their own. Built in the tile worker.
 */
import { dist } from '../math';
import {
  ROAD_DESIGN,
  ROAD_STRIDE,
  roadCode,
  RoadLine,
  RoadRank,
  RoadShape,
  type RoadMesh,
} from './road-records';
import {
  border,
  CURVE_M,
  distinct,
  onSegment,
  roundLine,
  type Bend,
  type NearBuildings,
  type RoadPath,
} from './road-lines';
import { paveKey } from '../pavement';
import { cornerReach } from '../life/curves';
import { FILLET } from '../life/config';
import { roadLanes } from '../road-lanes';
import { insidePolygon } from './tile-space';

type Point = { x: number; y: number };

/** How closely the drawn streets follow their bends' curves, so that their kerbs look round. */
const SMOOTH = { step: Math.PI / 18, off: CURVE_M };
/** A kerb's corner reaches along a street no farther than where a bend takes it this far off, m. */
const STRAIGHT_M = 0.15;

/** How far the cells' line round a kerb's corner may be off it, m. */
const ARC_M = 0.1;
/** How many sizes a kerb's corner is tried at, from its least to its widest. */
const CORNER_STEPS = 5;

/** A street's line without repeated points, and the curves of its bends (`bendRoads`). */
export type RoadLineInput = RoadPath & {
  /** m. */
  width: number;
  rank: RoadRank;
  oneway: boolean;
  /** A dirt road: it has no paint. */
  dirt?: boolean;
  /** One of concrete slabs. */
  concrete?: boolean;
  /** Not open yet: nothing is painted on it so far. */
  bare?: boolean;
  /** The caller's own, handed back by `outlines`. */
  tag: number;
  /** Its feature's, which its asphalt's age is told from (pavement.ts); without one it is gray. */
  id?: number;
};
export type RoadMark = {
  shape: number;
  at: Point;
  /** Degrees clockwise from north: along the street. */
  bearing: number;
  /** Across the street, m. */
  width: number;
};

/** A street's rank from its class and OSM kind. */
export function roadRank(className: string, kind: unknown): RoadRank {
  if (className === 'road_major') return RoadRank.major;
  if (className === 'road_mid') return RoadRank.mid;
  return kind === 'highway=service' ? RoadRank.service : RoadRank.minor;
}

/** What is painted along a street, and how many lanes that makes (`roadCode`). */
export function roadPaint({
  rank,
  width,
  oneway,
  dirt,
  bare,
}: Pick<RoadLineInput, 'rank' | 'width' | 'oneway' | 'dirt' | 'bare'>): {
  line: number;
  lanes: number;
} {
  if (dirt) return { line: RoadLine.dirt, lanes: 1 };
  if (bare) return { line: RoadLine.none, lanes: 1 };
  const lanes = roadLanes(width, oneway);
  if (rank < RoadRank.mid || width < 5 || (oneway && lanes < 2))
    return { line: RoadLine.none, lanes: 1 };
  if (oneway) return { line: RoadLine.dashed, lanes };
  return rank === RoadRank.major || width >= ROAD_DESIGN.solidWidth
    ? { line: RoadLine.solid, lanes }
    : { line: RoadLine.dashed, lanes: 2 * lanes };
}

type Street = Omit<RoadLineInput, 'points' | 'bends'> & {
  path: RoadPath;
  /** Those of its path, and where its width changes between them. */
  points: Point[];
  /** The bends of the path's own points. */
  bends: ReadonlyMap<Point, Bend>;
  /** m, per point: its own but for a taper into a wider street. */
  half: number[];
  /** Tile units along, per point. */
  along: number[];
  /** Where the middle paint stays away: units along, and how far either side. */
  gaps: { at: number; reach: number }[];
};
/** One street leaving a node, to the next of its points: `step` is which way that is. */
type Arm = { street: Street; index: number; step: number; dir: Point; length: number };
type Stretch = Pick<Street, 'points' | 'half' | 'along'>;
/** A street as it is drawn: along the curves of its bends, where that is in this tile. */
type Ribbon = {
  street: Street;
  stretches: Stretch[];
  /** What its middle paint runs along, units along: between its gaps. */
  painted: [number, number][];
};

const key = (p: Point) => `${Math.round(p.x)},${Math.round(p.y)}`;

/** Collects a tile's streets and markings while its features are read. */
export class RoadBuilder {
  private readonly lines: RoadLineInput[] = [];
  private readonly marks: RoadMark[] = [];
  private readonly rails: (readonly Point[])[] = [];
  private ribbons: Ribbon[] = [];
  private fans: { points: Point[]; tag: number }[] = [];

  line(line: RoadLineInput) {
    this.lines.push(line);
  }
  mark(mark: RoadMark) {
    this.marks.push(mark);
  }
  /** Where there is paint in the street so far. */
  get marked(): readonly Point[] {
    return this.marks.map(({ at }) => at);
  }
  /** A railway's track. */
  rail(points: readonly Point[]) {
    this.rails.push(distinct(points));
  }

  /**
   * `extent` is the tile's size in units: middle paint stops at its edge, where the next tile's
   * takes over, as the two count their dashes from different ends. So do kerbs' corners, which
   * keep off the `buildings`.
   */
  finish(unitMeters: number, extent: number, buildings: NearBuildings = () => []): RoadMesh {
    const out: number[] = [],
      keys: number[] = [],
      concrete: number[] = [];
    /** The records since the last ones are this street's. */
    const own = ({
      id,
      rank,
      concrete: slabs,
      bare,
    }: Pick<Street, 'id' | 'rank' | 'concrete' | 'bare'>) => {
      const key = id === undefined ? 0 : paveKey(id, rank >= RoadRank.mid);
      while (keys.length < out.length / ROAD_STRIDE) {
        keys.push(key);
        concrete.push(slabs ? (bare ? 2 : 1) : 0);
      }
    };
    const streets = this.lines.map(street).filter((s) => s.points.length > 1);
    taper(nodes(streets), unitMeters);
    for (const s of streets) measure(s);
    for (const arms of nodes(streets).values()) {
      if (arms.length < 2) continue;
      // Where a street only bends, its curve is all there is to round.
      if (curved(arms)) continue;
      if (arms.length > 2 || turns(arms)) interrupt(arms, unitMeters);
      this.fans.push(...corners(arms, unitMeters, extent, buildings, out, own));
    }
    tuck(nodes(streets), unitMeters);
    for (const mark of this.marks)
      if (mark.shape !== RoadShape.stop)
        clearMark(streets, mark.at, ROAD_DESIGN.clear[mark.shape]! / unitMeters, unitMeters);
    this.ribbons = streets.map((s) => ribbon(s, unitMeters, extent));
    for (const r of this.ribbons) {
      carriageway(r, unitMeters, extent, out);
      own(r.street);
    }
    for (const mark of this.marks) addMark(mark, unitMeters, out);
    const streetsEnd = out.length;
    tracks(this.rails, unitMeters, extent, out);
    const rails = (out.length - streetsEnd) / ROAD_STRIDE;
    return {
      ...{ records: Float32Array.from(out), rails, unitMeters },
      ...(keys.some((key) => key) && { keys: Uint32Array.from(keys) }),
      ...(concrete.some((slabs) => slabs) && { concrete: Uint8Array.from(concrete) }),
    };
  }

  /** After `finish`: the streets as convex fans around their first point, for the cell pass. */
  outlines(unitMeters: number, polygon: (points: readonly Point[], tag: number) => void) {
    for (const { street, stretches } of this.ribbons)
      for (const { points, half } of stretches)
        roundStrip(
          points,
          half.map((h) => h / unitMeters),
          (fan) => polygon(fan, street.tag),
        );
    for (const { points, tag } of this.fans) polygon(points, tag);
  }
}

function street({ points: line, bends: curves, ...rest }: RoadLineInput): Street {
  const path = { points: line.map((p) => ({ ...p })), bends: curves };
  const bends = new Map<Point, Bend>();
  path.points.forEach((p, i) => curves[i] && bends.set(p, curves[i]));
  return {
    ...{ ...rest, path, bends, points: [...path.points] },
    ...{ half: line.map(() => rest.width / 2), along: [], gaps: [] },
  };
}

function measure(s: Street) {
  s.along = [0];
  for (let i = 1; i < s.points.length; i++)
    s.along.push(s.along[i - 1]! + dist(s.points[i - 1]!, s.points[i]!));
}

/** Every point streets share, with the arms leaving it. */
function nodes(streets: readonly Street[]): Map<string, Arm[]> {
  const out = new Map<string, Arm[]>();
  for (const s of streets)
    s.points.forEach((p, index) => {
      const arms = out.get(key(p)) ?? [];
      if (!arms.length) out.set(key(p), arms);
      for (const step of [-1, 1]) {
        const next = s.points[index + step];
        if (!next) continue;
        const length = dist(p, next);
        const dir = { x: (next.x - p.x) / length, y: (next.y - p.y) / length };
        // The same street mapped twice is one arm.
        if (arms.some((a) => a.dir.x * dir.x + a.dir.y * dir.y > 0.996)) continue;
        arms.push({ street: s, index, step, dir, length });
      }
    });
  return out;
}

/** Where a street carries on as a wider one, let it widen first: a kerb has no steps. */
function taper(byNode: ReadonlyMap<string, readonly Arm[]>, unitMeters: number) {
  const wider = new Map<Street, { start?: number; end?: number }>();
  for (const arms of byNode.values())
    for (const arm of arms) {
      const start = arm.index === 0;
      if (!start && arm.index !== arm.street.points.length - 1) continue;
      for (const other of arms) {
        if (!curved(arms) && arm.dir.x * other.dir.x + arm.dir.y * other.dir.y > -0.85) continue;
        if (other.street.width <= arm.street.width) continue;
        const ends = wider.get(arm.street) ?? {};
        ends[start ? 'start' : 'end'] = other.street.width / 2;
        wider.set(arm.street, ends);
      }
    }
  for (const [s, ends] of wider)
    for (const side of ['end', 'start'] as const) {
      const half = ends[side];
      if (half === undefined) continue;
      const at = side === 'start' ? 0 : s.points.length - 1,
        next = side === 'start' ? 1 : at - 1;
      const a = s.points[at]!,
        b = s.points[next]!;
      const share = ROAD_DESIGN.taper / unitMeters / dist(a, b);
      s.half[at] = half;
      if (share >= 0.8) continue;
      const into = Math.max(at, next);
      s.points.splice(into, 0, { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });
      s.half.splice(into, 0, s.width / 2);
    }
}

/**
 * A street that ends on a narrower one would poke its round end out of the far kerb. Narrow it to
 * that street over the last of its way, where the other's own surface already covers it.
 */
function tuck(byNode: ReadonlyMap<string, readonly Arm[]>, unitMeters: number) {
  const ends = new Map<Street, { start?: End; end?: End }>();
  for (const arms of byNode.values())
    for (const arm of arms) {
      const start = arm.index === 0;
      if (!start && arm.index !== arm.street.points.length - 1) continue;
      const own = arm.street.half[arm.index]!;
      let half = 0,
        reach = 0;
      for (const other of arms) {
        if (other.street === arm.street) continue;
        const wide = other.street.half[other.index]!;
        const sin = Math.abs(arm.dir.x * other.dir.y - arm.dir.y * other.dir.x);
        half = Math.max(half, wide);
        if (sin > 0.35) reach = Math.max(reach, wide / sin);
      }
      if (reach === 0 || half >= own || reach / unitMeters >= arm.length * 0.9) continue;
      const found = ends.get(arm.street) ?? {};
      found[start ? 'start' : 'end'] = { half, reach: reach / unitMeters, dir: arm.dir };
      ends.set(arm.street, found);
    }
  for (const [s, { start, end }] of ends)
    for (const [side, into] of [
      [end, s.points.length - 1],
      [start, 1],
    ] as const) {
      if (!side) continue;
      const at = side === start ? 0 : into;
      const { x, y } = s.points[at]!;
      const point = { x: x + side.dir.x * side.reach, y: y + side.dir.y * side.reach };
      const along = side === start ? side.reach : s.along[at]! - side.reach;
      s.points.splice(into, 0, point);
      s.half.splice(into, 0, s.half[at]!);
      s.along.splice(into, 0, along);
      s.half[side === start ? 0 : into + 1] = side.half;
    }
}
type End = { half: number; reach: number; dir: Point };

const bendOf = ({ street, index }: Arm) => street.bends.get(street.points[index]!);
/** Two arms of one bend, whether or not the street has the same name after it. */
const curved = (arms: readonly Arm[]) => arms.length === 2 && arms.every(bendOf);

/** How far along an arm its street still runs straight, but for a hair. */
function straight(arm: Arm, unitMeters: number): number {
  const { street, index, step, length } = arm;
  const next = street.points[index + step]!,
    beyond = street.points[index + 2 * step];
  const bend = street.bends.get(next);
  // The archive's own point at the tile's border is no end to it: the street only goes on there.
  if (!bend && beyond && border(next) && onSegment(next, street.points[index]!, beyond).off < 1)
    return (
      length + straight({ ...arm, index: index + step, length: dist(next, beyond) }, unitMeters)
    );
  if (!bend) return length;
  // A curve is as far off its tangent as the square of the way along it.
  const { before } = bend.curve;
  const on = Math.sqrt((4 * before * STRAIGHT_M) / unitMeters / Math.sin(bend.turn));
  return length - Math.max(0, before - on);
}

/** Two arms of different streets meeting at a corner: a junction as much as three are. */
const turns = (arms: readonly Arm[]) =>
  arms.length === 2 &&
  arms[0]!.street !== arms[1]!.street &&
  arms[0]!.dir.x * arms[1]!.dir.x + arms[0]!.dir.y * arms[1]!.dir.y > -0.7;

/** Keep each street's middle paint out of the ones it crosses. */
function interrupt(arms: readonly Arm[], unitMeters: number) {
  for (const arm of arms) {
    let reach = 0;
    for (const other of arms) {
      if (other === arm || other.street.rank < Math.max(RoadRank.minor, arm.street.rank - 1))
        continue;
      const sin = Math.abs(arm.dir.x * other.dir.y - arm.dir.y * other.dir.x);
      // The street carrying on, whatever it is called there.
      if (sin < 0.35) continue;
      reach = Math.max(reach, other.street.width / 2 / sin + ROAD_DESIGN.clearance);
    }
    if (reach > 0)
      arm.street.gaps.push({ at: arm.street.along[arm.index]!, reach: reach / unitMeters });
  }
}

/**
 * Round the corner between each two neighbouring arms: a kerb never turns on a point. Returns the
 * ground each one adds to the streets.
 */
function corners(
  arms: readonly Arm[],
  unitMeters: number,
  extent: number,
  buildings: NearBuildings,
  out: number[],
  own: (street: Street) => void,
) {
  const fans: { points: Point[]; tag: number }[] = [];
  const around = [...arms].sort(
    (a, b) => Math.atan2(a.dir.y, a.dir.x) - Math.atan2(b.dir.y, b.dir.x),
  );
  around.forEach((a, i) => {
    const b = around[(i + 1) % around.length]!;
    let angle = Math.atan2(b.dir.y, b.dir.x) - Math.atan2(a.dir.y, a.dir.x);
    if (angle <= 0) angle += 2 * Math.PI;
    if (angle < ROAD_DESIGN.cornerAngle[0] || angle > ROAD_DESIGN.cornerAngle[1]) return;
    const sin = Math.sin(angle),
      cos = Math.cos(angle);
    const ha = a.street.half[a.index]! / unitMeters,
      hb = b.street.half[b.index]! / unitMeters;
    // Where the two edges meet, as far along each arm.
    const alongA = (hb + ha * cos) / sin,
      alongB = (ha + hb * cos) / sin;
    const node = a.street.points[a.index]!;
    const from = {
      x: node.x + (hb * a.dir.x + ha * b.dir.x) / sin,
      y: node.y + (hb * a.dir.y + ha * b.dir.y) / sin,
    };
    // The tile it is in sees all there is around it.
    if (Math.min(from.x, from.y) < 0 || Math.max(from.x, from.y) >= extent) return;
    const room = Math.min(straight(a, unitMeters) - alongA, straight(b, unitMeters) - alongB);
    const tan = Math.tan(angle / 2);
    const rank = Math.min(a.street.rank, b.street.rank);
    const usual = ROAD_DESIGN.corner[rank]! / unitMeters;
    let wide = Math.max(usual, ROAD_DESIGN.wideCorner / unitMeters);
    if (Math.PI - angle < (FILLET.kerbAngle * Math.PI) / 180) {
      // Traffic goes on through a gentle turn without slowing, along the curve of a bend.
      const reach = cornerReach(1 / tan, a.length, b.length, 1 / unitMeters);
      const gentle = (reach - Math.max(alongA, alongB)) * tan;
      wide = Math.max(wide, Math.min(gentle, ROAD_DESIGN.gentleCorner / unitMeters));
    }
    const most = Math.min(wide, room * tan);
    if (most * unitMeters < 0.3) return;
    const mid = { x: a.dir.x + b.dir.x, y: a.dir.y + b.dir.y };
    const away = 1 / Math.sin(angle / 2) / Math.hypot(mid.x, mid.y);
    // The arc faces back at the corner, between the points where it touches the two edges.
    const back = Math.atan2(-mid.y, -mid.x);
    const half = (Math.PI - angle) / 2;
    const rounded = (radius: number) => {
      const center = { x: from.x + mid.x * away * radius, y: from.y + mid.y * away * radius };
      const step = Math.sqrt((8 * ARC_M) / unitMeters / radius);
      return {
        radius,
        center,
        ground: [from, ...arc(center, radius, back - half, 2 * half, step)],
      };
    };
    const { radius, center, ground } = roundest(rounded, Math.min(usual, most), most, buildings);
    const lesser = a.street.rank < b.street.rank ? a.street : b.street;
    const both = edged(a.street) && edged(b.street);
    // Where one of the two is dirt, that is what the other's wheels cut the corner over.
    const line = a.street.dirt || b.street.dirt ? RoadLine.dirt : RoadLine.none;
    const code = roadCode(RoadShape.corner, lesser.rank, line, both);
    const r = radius * unitMeters;
    out.push(from.x, from.y, center.x, center.y, r, r, code, 0, 0, 0);
    own(lesser);
    fans.push({ points: ground, tag: lesser.tag });
  });
  return fans;
}

/**
 * The roundest of a corner's shapes, from a radius of `least` to `most`, whose ground takes nothing
 * of a building that the least one leaves.
 */
function roundest<T extends { ground: Point[] }>(
  rounded: (radius: number) => T,
  least: number,
  most: number,
  buildings: NearBuildings,
): T {
  const first = rounded(least);
  if (most <= least) return first;
  const last = rounded(most);
  const near = [...buildings(last.ground)];
  if (!near.length) return last;
  const free = near.flatMap(([outer]) => outer!).filter((p) => !insidePolygon([first.ground], p));
  let found = first;
  for (let i = 1; i <= CORNER_STEPS; i++) {
    const next = rounded(least + ((most - least) * i) / CORNER_STEPS);
    if (free.some((p) => insidePolygon([next.ground], p))) break;
    if (next.ground.some((p, at) => at > 0 && near.some((rings) => insidePolygon(rings, p)))) break;
    found = next;
  }
  return found;
}

/** Middle paint stops at a crosswalk or an arrow; `at` is on the street or beside it. */
function clearMark(streets: readonly Street[], at: Point, reach: number, unitMeters: number) {
  for (const s of streets)
    for (let i = 1; i < s.points.length; i++) {
      const { t, off } = onSegment(at, s.points[i - 1]!, s.points[i]!);
      if (off * unitMeters > 1.5) continue;
      const cut = s.along[i - 1]! + t * (s.along[i]! - s.along[i - 1]!);
      s.gaps.push({ at: cut, reach });
      break;
    }
}

const edged = (s: Pick<Street, 'rank' | 'width' | 'dirt'>) =>
  !s.dirt &&
  (s.rank === RoadRank.major || (s.rank === RoadRank.mid && s.width >= ROAD_DESIGN.edgedWidth));

/** Points along an arc, close enough together to look round. */
const arc = (
  center: Point,
  radius: number,
  from: number,
  sweep: number,
  /** The most it turns from one to the next, radians. */
  most = Infinity,
): Point[] => {
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / Math.min(Math.PI / 8, most)));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: center.x + Math.cos(from + (sweep * i) / steps) * radius,
    y: center.y + Math.sin(from + (sweep * i) / steps) * radius,
  }));
};

/** The share of a segment inside the tile, or no more than `past` its edge. */
function inside(a: Point, b: Point, extent: number, past = 0): [number, number] {
  let from = 0,
    to = 1;
  for (const axis of ['x', 'y'] as const) {
    const d = b[axis] - a[axis];
    if (d === 0) {
      if (a[axis] < -past || a[axis] >= extent + past) return [0, 0];
      continue;
    }
    const at = [(-past - a[axis]) / d, (extent + past - a[axis]) / d].sort((p, q) => p - q);
    from = Math.max(from, at[0]!);
    to = Math.min(to, at[1]!);
  }
  return to > from ? [from, to] : [0, 0];
}

/** The value at `x` of a line through points `xs`, `ys`; it carries on level past its ends. */
function level(x: number, xs: readonly number[], ys: readonly number[]) {
  let i = 1;
  while (i < xs.length - 1 && xs[i]! < x) i++;
  const span = xs[i]! - xs[i - 1]!;
  const t = span ? Math.max(0, Math.min(1, (x - xs[i - 1]!) / span)) : 1;
  return ys[i - 1]! + (ys[i]! - ys[i - 1]!) * t;
}

/**
 * A street along its curves. It was worked out along its own line, so what is known of it there,
 * its width and where its paint stops, is carried over to where that comes on the curves.
 */
function ribbon(s: Street, unitMeters: number, extent: number): Ribbon {
  const { points, at } = roundLine(s.path, unitMeters, SMOOTH);
  // Where only its width changes there is a point of its own to add.
  const own = new Set(s.path.points);
  s.points.forEach((p, i) => {
    if (own.has(p)) return;
    const d = s.along[i]!;
    let next = at.findIndex((other) => other > d);
    if (next < 0) next = at.length;
    if (d - (at[next - 1] ?? -Infinity) < 1 || (at[next] ?? Infinity) - d < 1) return;
    const xs = points.map((q) => q.x),
      ys = points.map((q) => q.y);
    points.splice(next, 0, { x: level(d, at, xs), y: level(d, at, ys) });
    at.splice(next, 0, d);
  });
  const along = [0];
  for (let i = 1; i < points.length; i++)
    along.push(along[i - 1]! + dist(points[i - 1]!, points[i]!));
  const half = at.map((d) => level(d, s.along, s.half));
  const total = s.along.at(-1)!;
  const mapped = (d: number) =>
    d <= 0 ? d : d >= total ? along.at(-1)! + d - total : level(d, at, along);
  const line: Stretch = { points, half, along };
  return {
    street: s,
    stretches: within(line, unitMeters, extent),
    painted: s.dirt || roadPaint(s).line === RoadLine.none ? [] : painted(),
  };

  function painted() {
    let out: [number, number][] = [[0, along.at(-1)!]];
    for (const { at: middle, reach } of s.gaps) {
      const [start, end] = [mapped(middle - reach), mapped(middle + reach)];
      out = out.flatMap(([from, to]): [number, number][] =>
        end <= from || start >= to
          ? [[from, to]]
          : [
              [from, start],
              [end, to],
            ],
      );
    }
    return out.filter(([from, to]) => to - from >= ROAD_DESIGN.stretch / unitMeters);
  }
}

/**
 * The stretches of a line in its tile, and half its width past the edge. The tile next door draws
 * the rest: this one sees its bends cut short, so the two would not lie on each other.
 */
function within({ points, half, along }: Stretch, unitMeters: number, extent: number): Stretch[] {
  const out: Stretch[] = [];
  let open: Stretch | undefined;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const wide = Math.max(half[i - 1]!, half[i]!) / unitMeters;
    const [from, to] = inside(a, b, extent, wide);
    const add = (t: number) => {
      const mix = (p: number, q: number) => p + (q - p) * t;
      open!.points.push({ x: mix(a.x, b.x), y: mix(a.y, b.y) });
      open!.half.push(mix(half[i - 1]!, half[i]!));
      open!.along.push(mix(along[i - 1]!, along[i]!));
    };
    if (from > 0 || to <= from) open = undefined;
    if (to <= from) continue;
    if (!open) {
      out.push((open = { points: [], half: [], along: [] }));
      add(from);
    }
    add(to);
    if (to < 1) open = undefined;
  }
  return out;
}

function carriageway(r: Ribbon, unitMeters: number, extent: number, out: number[]) {
  const { street } = r,
    { line, lanes } = roadPaint(street);
  const code = roadCode(RoadShape.carriageway, street.rank, line, edged(street), lanes);
  for (const { points, half, along } of r.stretches)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!;
      const start = along[i - 1]!,
        length = along[i]! - start;
      if (length === 0) continue;
      const [first, last] = inside(a, b, extent);
      const here = r.painted
        .map(([from, to]) => [
          Math.max(from - start, first * length) * unitMeters,
          Math.min(to - start, last * length) * unitMeters,
        ])
        .filter(([from, to]) => to! > from!);
      // The road itself rides on the first stretch; any others repeat it, which MAX hides.
      for (const [from, to] of here.length ? here : [[0, 0]])
        out.push(
          ...[a.x, a.y, b.x, b.y, half[i - 1]!, half[i]!, code],
          ...[start * unitMeters, from!, to!],
        );
    }
}

/** Railway tracks: a record per segment, mitred where they bend so that the rails run on. */
function tracks(
  lines: readonly (readonly Point[])[],
  unitMeters: number,
  extent: number,
  out: number[],
) {
  const code = roadCode(RoadShape.rail);
  const angle = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
  /** Which way tracks leave the points where they end, for the next one to carry on from. */
  const leaving = new Map<string, number[]>();
  for (const line of lines) {
    if (line.length < 2) continue;
    for (const [end, next] of [
      [line[0]!, line[1]!],
      [line.at(-1)!, line.at(-2)!],
    ] as const)
      leaving.set(key(end), [...(leaving.get(key(end)) ?? []), angle(end, next)]);
  }
  /** Half the bend between two headings, as a tangent; none past a gentle one, as at a switch. */
  const miter = (into: number, on: number) => {
    const turn = Math.atan2(Math.sin(on - into), Math.cos(on - into));
    return Math.abs(turn) < 1 ? Math.tan(turn / 2) : 0;
  };
  /** The one other track at an end, as a heading away from it. */
  const other = (end: Point, own: number) => {
    const found = leaving.get(key(end))!;
    return found.length === 2 ? found[found[0] === own ? 1 : 0] : undefined;
  };
  for (const line of lines) {
    let along = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!,
        b = line[i]!;
      const heading = angle(a, b),
        back = angle(b, a);
      const before = i > 1 ? angle(line[i - 2]!, a) : flip(other(a, heading));
      const after = i < line.length - 1 ? angle(b, line[i + 1]!) : other(b, back);
      const length = dist(a, b);
      // The next tile draws its own, and counts its ties from another end.
      const [first, last] = inside(a, b, extent);
      if (last > first)
        out.push(
          ...[a.x + (b.x - a.x) * first, a.y + (b.y - a.y) * first],
          ...[a.x + (b.x - a.x) * last, a.y + (b.y - a.y) * last],
          first === 0 && before !== undefined ? miter(before, heading) : 0,
          last === 1 && after !== undefined ? miter(heading, after) : 0,
          ...[code, (along + first * length) * unitMeters, 0, 0],
        );
      along += length;
    }
  }
}
const flip = (heading: number | undefined) =>
  heading === undefined ? undefined : heading + Math.PI;

function addMark({ shape, at, bearing, width }: RoadMark, unitMeters: number, out: number[]) {
  const theta = (bearing * Math.PI) / 180;
  const length =
    shape === RoadShape.crosswalk
      ? ROAD_DESIGN.crosswalk
      : shape === RoadShape.stop
        ? ROAD_DESIGN.stop
        : shape === RoadShape.hump
          ? ROAD_DESIGN.hump
          : ROAD_DESIGN.arrow[0];
  const dx = (Math.sin(theta) * length) / 2 / unitMeters,
    dy = (-Math.cos(theta) * length) / 2 / unitMeters;
  const across = shape === RoadShape.arrow ? Math.min(width, ROAD_DESIGN.arrow[1]) : width;
  out.push(
    ...[at.x - dx, at.y - dy, at.x + dx, at.y + dy, across / 2, across / 2, roadCode(shape)],
    ...[0, 0, 0],
  );
}

/**
 * A street's outline for the cell pass, the same shape as its ribbon: a quad per segment, with
 * wedges where it bends and around its ends. `half` is per point.
 */
export function roundStrip(
  points: readonly Point[],
  half: readonly number[],
  polygon: (points: readonly Point[]) => void,
) {
  let before: number | undefined;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const nx = -Math.sin(angle),
      ny = Math.cos(angle);
    const ha = half[i - 1]!,
      hb = half[i]!;
    polygon([
      { x: a.x + nx * ha, y: a.y + ny * ha },
      { x: a.x - nx * ha, y: a.y - ny * ha },
      { x: b.x - nx * hb, y: b.y - ny * hb },
      { x: b.x + nx * hb, y: b.y + ny * hb },
    ]);
    if (before === undefined) polygon([a, ...arc(a, ha, angle + Math.PI / 2, Math.PI)]);
    else {
      const turn = angle - before;
      const bend =
        turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn;
      // The wedge opens on the outside of the bend.
      if (Math.abs(bend) > 0.05)
        polygon([a, ...arc(a, ha, before - (Math.sign(bend) * Math.PI) / 2, bend)]);
    }
    if (i === points.length - 1) polygon([b, ...arc(b, hb, angle - Math.PI / 2, Math.PI)]);
    before = angle;
  }
}
