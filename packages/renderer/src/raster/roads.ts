/**
 * The road layer's geometry (roads.ts draws it): what a tile's centre lines and markings say
 * about its streets, one small record per shape. A shape is a rounded bar, or the corner between
 * two of them, and the shader works out how far inside it a pixel is, so bends are smooth and
 * joints need no triangles of their own. Built in the tile worker.
 */
import {
  ROAD_DESIGN,
  roadCode,
  RoadLine,
  RoadRank,
  RoadShape,
  type RoadMesh,
} from './road-records';

type Point = { x: number; y: number };

export type RoadLineInput = {
  points: readonly Point[];
  /** m. */
  width: number;
  rank: RoadRank;
  oneway: boolean;
  /** The caller's own, handed back by `outlines`. */
  tag: number;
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

/** What is painted down the middle of a street. */
export function roadLine({
  rank,
  width,
  oneway,
}: Pick<RoadLineInput, 'rank' | 'width' | 'oneway'>): number {
  if (rank < RoadRank.mid || width < 5) return RoadLine.none;
  if (oneway) return width >= ROAD_DESIGN.lanesWidth ? RoadLine.lanes : RoadLine.dashed;
  return rank === RoadRank.major || width >= ROAD_DESIGN.lanesWidth
    ? RoadLine.solid
    : RoadLine.dashed;
}

type Street = RoadLineInput & {
  points: Point[];
  /** m, per point: its own but for a taper into a wider street. */
  half: number[];
  /** Tile units along, per point. */
  along: number[];
  /** Where the middle paint stays away: units along, and how far either side. */
  gaps: { at: number; reach: number }[];
};
/** One street leaving a node. */
type Arm = { street: Street; index: number; dir: Point; length: number };

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const key = (p: Point) => `${Math.round(p.x)},${Math.round(p.y)}`;

/** Where `p` falls on a segment: its share along, and how far off it is. */
function onSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  );
  return { t, off: Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) };
}

/** Collects a tile's streets and markings while its features are read. */
export class RoadBuilder {
  private readonly lines: RoadLineInput[] = [];
  private readonly marks: RoadMark[] = [];
  private streets: Street[] = [];
  private fans: { points: Point[]; tag: number }[] = [];

  line(line: RoadLineInput) {
    this.lines.push(line);
  }
  mark(mark: RoadMark) {
    this.marks.push(mark);
  }

  /**
   * `extent` is the tile's size in units: middle paint stops at its edge, where the next tile's
   * takes over, as the two count their dashes from different ends.
   */
  finish(unitMeters: number, extent: number): RoadMesh {
    const out: number[] = [];
    const streets = (this.streets = this.lines.map(street).filter((s) => s.points.length > 1));
    joinEnds(streets);
    taper(nodes(streets), unitMeters);
    for (const s of streets) measure(s);
    for (const arms of nodes(streets).values()) {
      if (arms.length < 2) continue;
      if (arms.length > 2 || turns(arms)) interrupt(arms, unitMeters);
      this.fans.push(...corners(arms, unitMeters, out));
    }
    for (const mark of this.marks)
      if (mark.shape !== RoadShape.stop)
        clearMark(streets, mark.at, ROAD_DESIGN.clear[mark.shape]! / unitMeters, unitMeters);
    for (const s of streets) carriageway(s, unitMeters, extent, out);
    for (const mark of this.marks) addMark(mark, unitMeters, out);
    return { records: Float32Array.from(out), unitMeters };
  }

  /** After `finish`: the streets as convex fans around their first point, for the cell pass. */
  outlines(unitMeters: number, polygon: (points: readonly Point[], tag: number) => void) {
    for (const s of this.streets)
      roundStrip(
        s.points,
        s.half.map((half) => half / unitMeters),
        (points) => polygon(points, s.tag),
      );
    for (const { points, tag } of this.fans) polygon(points, tag);
  }
}

function street(line: RoadLineInput): Street {
  const points = line.points
    .filter((p, i) => i === 0 || p.x !== line.points[i - 1]!.x || p.y !== line.points[i - 1]!.y)
    .map(({ x, y }) => ({ x, y }));
  return { ...line, points, half: points.map(() => line.width / 2), along: [], gaps: [] };
}

/**
 * Simplified tiles can lose the point where a side street meets a through street: put it back, so
 * the two share a node.
 */
function joinEnds(streets: readonly Street[], tolerance = 6) {
  const shared = new Map<string, number>();
  for (const s of streets)
    for (const p of s.points) shared.set(key(p), (shared.get(key(p)) ?? 0) + 1);
  for (const s of streets)
    for (const end of [s.points[0]!, s.points.at(-1)!]) {
      if (shared.get(key(end))! > 1) continue;
      let best: { into: Street; index: number; off: number } | undefined;
      for (const into of streets) {
        if (into === s) continue;
        for (let i = 1; i < into.points.length; i++) {
          const { off } = onSegment(end, into.points[i - 1]!, into.points[i]!);
          if (off < (best?.off ?? tolerance)) best = { into, index: i, off };
        }
      }
      if (!best) continue;
      best.into.points.splice(best.index, 0, { ...end });
      best.into.half.splice(best.index, 0, best.into.width / 2);
      shared.set(key(end), 2);
    }
}

function measure(s: Street) {
  s.along = [0];
  for (let i = 1; i < s.points.length; i++)
    s.along.push(s.along[i - 1]! + distance(s.points[i - 1]!, s.points[i]!));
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
        const length = distance(p, next);
        const dir = { x: (next.x - p.x) / length, y: (next.y - p.y) / length };
        // The same street mapped twice is one arm.
        if (arms.some((a) => a.dir.x * dir.x + a.dir.y * dir.y > 0.996)) continue;
        arms.push({ street: s, index, dir, length });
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
        if (arm.dir.x * other.dir.x + arm.dir.y * other.dir.y > -0.85) continue;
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
      const share = ROAD_DESIGN.taper / unitMeters / distance(a, b);
      s.half[at] = half;
      if (share >= 0.8) continue;
      const into = Math.max(at, next);
      s.points.splice(into, 0, { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });
      s.half.splice(into, 0, s.width / 2);
    }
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
function corners(arms: readonly Arm[], unitMeters: number, out: number[]) {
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
    const room = Math.min(a.length - alongA, b.length - alongB);
    const tan = Math.tan(angle / 2);
    const wanted = ROAD_DESIGN.corner[Math.min(a.street.rank, b.street.rank)]! / unitMeters;
    const radius = Math.min(wanted, room * tan);
    if (radius * unitMeters < 0.3) return;
    const node = a.street.points[a.index]!;
    const from = {
      x: node.x + (hb * a.dir.x + ha * b.dir.x) / sin,
      y: node.y + (hb * a.dir.y + ha * b.dir.y) / sin,
    };
    const mid = { x: a.dir.x + b.dir.x, y: a.dir.y + b.dir.y };
    const away = radius / Math.sin(angle / 2) / Math.hypot(mid.x, mid.y);
    const lesser = a.street.rank < b.street.rank ? a.street : b.street;
    const center = { x: from.x + mid.x * away, y: from.y + mid.y * away };
    const both = edged(a.street) && edged(b.street);
    const code = roadCode(RoadShape.corner, lesser.rank, 0, both);
    const r = radius * unitMeters;
    out.push(from.x, from.y, center.x, center.y, r, r, code, 0, 0, 0);
    // The arc faces back at the corner, between the points where it touches the two edges.
    const back = Math.atan2(-mid.y, -mid.x);
    const half = (Math.PI - angle) / 2;
    fans.push({
      points: [from, ...arc(center, radius, back - half, 2 * half)],
      tag: lesser.tag,
    });
  });
  return fans;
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

const edged = (s: Pick<Street, 'rank' | 'width'>) =>
  s.rank === RoadRank.major || (s.rank === RoadRank.mid && s.width >= ROAD_DESIGN.edgedWidth);

/** Points along an arc, close enough together to look round. */
const arc = (center: Point, radius: number, from: number, sweep: number): Point[] => {
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 8)));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: center.x + Math.cos(from + (sweep * i) / steps) * radius,
    y: center.y + Math.sin(from + (sweep * i) / steps) * radius,
  }));
};

/** The share of a segment inside the tile. */
function inside(a: Point, b: Point, extent: number): [number, number] {
  let from = 0,
    to = 1;
  for (const axis of ['x', 'y'] as const) {
    const d = b[axis] - a[axis];
    if (d === 0) {
      if (a[axis] < 0 || a[axis] >= extent) return [0, 0];
      continue;
    }
    const at = [-a[axis] / d, (extent - a[axis]) / d].sort((p, q) => p - q);
    from = Math.max(from, at[0]!);
    to = Math.min(to, at[1]!);
  }
  return to > from ? [from, to] : [0, 0];
}

/** The stretches of a street its middle paint runs along, tile units: between its gaps. */
function stretches(s: Street, unitMeters: number): [number, number][] {
  let out: [number, number][] = [[0, s.along.at(-1)!]];
  for (const { at, reach } of s.gaps)
    out = out.flatMap(([from, to]): [number, number][] =>
      at + reach <= from || at - reach >= to
        ? [[from, to]]
        : [
            [from, at - reach],
            [at + reach, to],
          ],
    );
  return out.filter(([from, to]) => to - from >= ROAD_DESIGN.stretch / unitMeters);
}

function carriageway(s: Street, unitMeters: number, extent: number, out: number[]) {
  const line = roadLine(s);
  const code = roadCode(RoadShape.carriageway, s.rank, line, edged(s));
  const painted = line === RoadLine.none ? [] : stretches(s, unitMeters);
  for (let i = 1; i < s.points.length; i++) {
    const a = s.points[i - 1]!,
      b = s.points[i]!;
    const start = s.along[i - 1]!,
      length = s.along[i]! - start;
    if (length === 0) continue;
    const [first, last] = inside(a, b, extent);
    const here = painted
      .map(([from, to]) => [
        Math.max(from - start, first * length) * unitMeters,
        Math.min(to - start, last * length) * unitMeters,
      ])
      .filter(([from, to]) => to! > from!);
    // The road itself rides on the first stretch; any others repeat it, which MAX hides.
    for (const [from, to] of here.length ? here : [[0, 0]])
      out.push(
        ...[a.x, a.y, b.x, b.y, s.half[i - 1]!, s.half[i]!, code],
        ...[start * unitMeters, from!, to!],
      );
  }
}

function addMark({ shape, at, bearing, width }: RoadMark, unitMeters: number, out: number[]) {
  const theta = (bearing * Math.PI) / 180;
  const length =
    shape === RoadShape.crosswalk
      ? ROAD_DESIGN.crosswalk
      : shape === RoadShape.stop
        ? ROAD_DESIGN.stop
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
