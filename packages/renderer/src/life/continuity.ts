import { ADOPT, isWalker, usableLines } from './config';
import { LifeLine, type LifeGeometry } from './geometry';
import { frameBetween } from './frames';
import { VEHICLES } from './vehicles';
import type { Mover, TileLife } from './simulate';
import type { ContinuityRejection } from './diagnostics';
import { EXTENT } from '../raster/tile-space';
import { copyVehicleEffects } from './vehicle-effects';

export type AdoptionOptions = {
  /** World context at activation; standalone transfers inherit the source's last step. */
  crossingClock?: number;
  crossingMinimum?: number;
  snapM?: number;
  bearingDeg?: number;
  replace?: Mover;
  reject?: (reason: ContinuityRejection) => void;
  nudgeM?: number;
  /** Geographic seam transfers must project onto an owned portion of a buffered line. */
  insideTile?: boolean;
};
type Segment = {
  line: number;
  v: number;
  ax: number;
  ay: number;
  dx: number;
  dy: number;
  length: number;
};

/** Built only on a tile's first zoom transfer. Index actual crossed cells, not a diagonal AABB. */
export class SegmentGrid {
  private readonly bins = new Map<number, Map<number, Segment[]>>();
  private readonly cell: number;
  readonly identified: boolean;

  constructor(geo: LifeGeometry, perMeter: number) {
    this.cell = 16 * perMeter;
    this.identified = !!geo.lineIds?.some((id) => id !== 0);
    for (let line = 0; line < geo.kinds.length; line++) {
      for (let v = geo.starts[line]!; v + 1 < geo.starts[line + 1]!; v++) {
        const ax = geo.coords[v * 2]!,
          ay = geo.coords[v * 2 + 1]!;
        const dx = geo.coords[v * 2 + 2]! - ax,
          dy = geo.coords[v * 2 + 3]! - ay;
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        const segment = { line, v, ax, ay, dx, dy, length };
        const cuts = [0, 1];
        for (const [a, delta] of [
          [ax, dx],
          [ay, dy],
        ]) {
          if (!delta) continue;
          const lo = Math.min(a!, a! + delta),
            hi = Math.max(a!, a! + delta);
          for (let edge = Math.floor(lo / this.cell) + 1; edge * this.cell < hi; edge++)
            cuts.push((edge * this.cell - a!) / delta);
        }
        cuts.sort((a, b) => a - b);
        const keys = new Map<number, Set<number>>();
        const put = (t: number) => {
          const row = Math.floor((ay + t * dy) / this.cell);
          const col = Math.floor((ax + t * dx) / this.cell);
          let cols = keys.get(row);
          if (!cols) keys.set(row, (cols = new Set()));
          cols.add(col);
        };
        put(0);
        put(1);
        for (let i = 1; i < cuts.length; i++) put((cuts[i - 1]! + cuts[i]!) / 2);
        for (const [row, cols] of keys) {
          let bins = this.bins.get(row);
          if (!bins) this.bins.set(row, (bins = new Map<number, Segment[]>()));
          for (const col of cols) {
            const bin = bins.get(col);
            if (bin) bin.push(segment);
            else bins.set(col, [segment]);
          }
        }
      }
    }
  }

  near(x: number, y: number, reach: number): readonly Segment[] {
    const found = new Set<Segment>();
    for (
      let row = Math.floor((y - reach) / this.cell);
      row <= Math.floor((y + reach) / this.cell);
      row++
    )
      for (
        let col = Math.floor((x - reach) / this.cell);
        col <= Math.floor((x + reach) / this.cell);
        col++
      )
        for (const segment of this.bins.get(row)?.get(col) ?? []) found.add(segment);
    // Legacy closest-segment ties are resolved by original geometry order.
    return [...found].sort((a, b) => a.line - b.line || a.v - b.v);
  }

  /** Candidate line order matches the full geometry scan, including duplicate identities. */
  linesNear(x: number, y: number, reach: number): readonly number[] {
    const found = new Set<number>();
    for (
      let row = Math.floor((y - reach) / this.cell);
      row <= Math.floor((y + reach) / this.cell);
      row++
    )
      for (
        let col = Math.floor((x - reach) / this.cell);
        col <= Math.floor((x + reach) / this.cell);
        col++
      )
        for (const segment of this.bins.get(row)?.get(col) ?? []) found.add(segment.line);
    return [...found].sort((a, b) => a - b);
  }
}

/** Point matching is independent of whether either neighboring directed arm is legal. */
function* matchingVertices(geo: LifeGeometry, line: number, x: number, y: number) {
  for (let v = geo.starts[line]!; v < geo.starts[line + 1]!; v++)
    if (Math.hypot(geo.coords[v * 2]! - x, geo.coords[v * 2 + 1]! - y) <= ADOPT.vertexSnap) yield v;
}

/** The vertices a line starts and ends at, the way it is travelled. */
function lineEnds(geo: LifeGeometry, line: number, dir: 1 | -1): [number, number] {
  const first = geo.starts[line]!,
    last = geo.starts[line + 1]! - 1;
  return dir === 1 ? [first, last] : [last, first];
}

/**
 * A line end code (as on `Mover`) at `shared` in another tile's lines, or undefined if that road
 * isn't there. `arriving` is a line it came by, which was travelled the other way.
 */
function projectArm(
  target: TileLife,
  source: TileLife,
  grid: SegmentGrid,
  code: number,
  shared: number,
  arriving = false,
): number | undefined {
  const old = source.directedExit(code, shared),
    id = source.geo.lineIds?.[old.line];
  if (!id) return;
  const frame = frameBetween(source.tile, target.tile);
  const x = frame.x + source.geo.coords[old.vertex * 2]! * frame.scale;
  const y = frame.y + source.geo.coords[old.vertex * 2 + 1]! * frame.scale;
  const [hx, hy] = source.endHeading(code, old.vertex);
  for (const line of grid.linesNear(x, y, ADOPT.vertexSnap)) {
    if (target.geo.lineIds?.[line] !== id) continue;
    const oneway = target.geo.oneway?.[line];
    for (const v of matchingVertices(target.geo, line, x, y)) {
      for (const direction of [1, -1] as const) {
        const next = v + direction;
        if (
          next < target.geo.starts[line]! ||
          next >= target.geo.starts[line + 1]! ||
          (oneway && oneway !== (arriving ? -direction : direction))
        )
          continue;
        const mapped = line * 2 + (direction === 1 ? 0 : 1);
        const [dx, dy] = target.endHeading(mapped, v);
        if (hx * dx + hy * dy > 0) return mapped;
      }
    }
  }
}

/** No mutation or random draws: source and preview may coexist until an admission commits. */
export function projectMover(
  target: TileLife,
  source: TileLife,
  m: Mover,
  grid: SegmentGrid,
  options: AdoptionOptions = {},
): Mover | undefined {
  const frame = frameBetween(source.tile, target.tile);
  const nudge = (options.nudgeM ?? 0) * source.perMeter;
  const x = frame.x + (m.x + m.hx * nudge) * frame.scale,
    y = frame.y + (m.y + m.hy * nudge) * frame.scale;
  const oldPose = source.pose(m);
  const oldX = frame.x + oldPose.x * frame.scale,
    oldY = frame.y + oldPose.y * frame.scale;
  const reach =
    Math.min(options.snapM ?? ADOPT.snap, isWalker(m.kind) ? 2 : Infinity) * target.perMeter;
  const bearing = Math.cos(((options.bearingDeg ?? ADOPT.bearing) * Math.PI) / 180);
  const id = source.geo.lineIds?.[m.line];
  let best: { segment: Segment; t: number; dir: 1 | -1; distance: number } | undefined;
  let rejection: ContinuityRejection = 'geometry';
  for (const segment of grid.near(x, y, reach)) {
    const { line, ax, ay, dx, dy, length } = segment;
    const kind = target.geo.kinds[line]! as LifeLine;
    if (!usableLines[m.kind].includes(kind)) continue;
    if (id && grid.identified && target.geo.lineIds?.[line] !== id) continue;
    if (m.kind === 'boat' && kind === LifeLine.canal && m.vehicle === 'motorboat') {
      rejection = 'directionCraft';
      continue;
    }
    const width = target.geo.widths[line];
    if (m.kind === 'vehicle' && m.vehicle && width && VEHICLES[m.vehicle].width > width) {
      rejection = 'directionCraft';
      continue;
    }
    let lo = 0,
      hi = 1;
    if (options.insideTile) {
      // Tile vertices are independently quantized. The closest buffered point can
      // lie just outside even after the source cursor crosses the edge.
      const inset = 0.001 * target.perMeter;
      for (const [a, delta] of [
        [ax, dx],
        [ay, dy],
      ]) {
        if (!delta) {
          if (a! < inset || a! > EXTENT - inset) lo = 2;
        } else {
          const first = (inset - a!) / delta,
            last = (EXTENT - inset - a!) / delta;
          lo = Math.max(lo, Math.min(first, last));
          hi = Math.min(hi, Math.max(first, last));
        }
      }
      if (lo > hi) continue;
    }
    const t = Math.max(lo, Math.min(hi, ((x - ax) * dx + (y - ay) * dy) / length ** 2));
    const distance = Math.hypot(ax + dx * t - x, ay + dy * t - y);
    if (distance > reach || (best && distance >= best.distance)) continue;
    const dir: 1 | -1 = m.hx * dx + m.hy * dy >= 0 ? 1 : -1;
    if (m.kind === 'vehicle' && target.geo.oneway?.[line] && target.geo.oneway[line] !== dir) {
      rejection = 'directionCraft';
      continue;
    }
    // Someone still coming round a bend is matched by the way they are walking. A vehicle's nose
    // leaves its road in a corner, so it may also match by its road. Its pose is compared below.
    const along = (h: { hx: number; hy: number }) => ((h.hx * dx + h.hy * dy) * dir) / length;
    if (!m.train && along(m.bend ? m : oldPose) < bearing && !(m.vehicle && along(m) >= bearing)) {
      rejection = 'pose';
      continue;
    }
    best = { segment, t, dir, distance };
  }
  if (!best) {
    options.reject?.(rejection);
    return;
  }
  const { segment: s, t, dir } = best;
  // Rounding the outside of a corner, a walker's cursor is a little short of the line's start.
  const past = ((x - s.ax) * s.dx + (y - s.ay) * s.dy) / s.length ** 2;
  const short = dir === 1 ? past : 1 - past;
  const at = isWalker(m.kind) && m.d < 0 && short < 0 && t === (dir === 1 ? 0 : 1) ? past : t;
  const scale = target.perMeter / source.perMeter;
  // A stable preview shape avoids spread/override transitions for the 600-agent batch.
  // A preview shares immutable group members; ownership commits retain the original array.
  const preview: Mover = {
    kind: m.kind,
    line: s.line,
    from: dir === 1 ? s.v : s.v + 1,
    dir,
    d: (dir === 1 ? at : 1 - at) * s.length,
    x: s.ax + at * s.dx,
    y: s.ay + at * s.dy,
    hx: (s.dx * dir) / s.length,
    hy: (s.dy * dir) / s.length,
    speed: m.speed * scale,
    v: m.v === undefined ? undefined : m.v * scale,
    vehicle: m.vehicle,
    paint: m.paint,
    lane: m.lane,
    chosenLane: m.chosenLane,
    laneBefore: m.laneBefore,
    lat: m.lat,
    latYaw: m.latYaw,
    maneuver: m.maneuver,
    laneSignal: m.laneSignal,
    lanePatience: m.lanePatience,
    laneCooldown: m.laneCooldown,
    filterRetry: m.filterRetry,
    roadScan: m.roadScan,
    roadShift: m.roadShift,
    roadYaw: m.roadYaw,
    bend: m.bend,
    pause: m.pause,
    rank: m.rank,
    group: m.group,
    walked: m.walked,
    avoid: m.avoid,
    waiting: m.waiting,
    rush: m.rush,
  };
  if (m.roadSteering !== undefined) preview.roadSteering = m.roadSteering;
  if (m.roadBackoff !== undefined) preview.roadBackoff = m.roadBackoff;
  if (m.livery !== undefined) preview.livery = m.livery;
  if (m.pedals !== undefined) preview.pedals = m.pedals;
  if (m.emergency) preview.emergency = m.emergency;
  if (m.service) preview.service = m.service;
  if (m.hauls) preview.hauls = m.hauls;
  if (m.siren) preview.siren = m.siren;
  if (m.creep) preview.creep = m.creep;
  // A crew's stop goes along with its vehicle, and is known by the vehicle itself (`takeOver`).
  const stopped = m.service ? m : preview;
  if (m.curveLengthM !== undefined) preview.curveLengthM = m.curveLengthM;
  if (m.curveCorner) {
    const x = frame.x + m.curveCorner.x * frame.scale;
    const y = frame.y + m.curveCorner.y * frame.scale;
    for (const v of matchingVertices(target.geo, s.line, x, y)) {
      const point = { x: target.geo.coords[v * 2]!, y: target.geo.coords[v * 2 + 1]! };
      preview.curveCorner = point;
      break;
    }
    if (!preview.curveCorner) delete preview.curveLengthM;
  }
  if (m.junctionRoute) {
    const exits: number[] = [];
    let shared = m.dir === 1 ? source.geo.starts[m.line + 1]! - 1 : source.geo.starts[m.line]!;
    for (const code of m.junctionRoute.exits) {
      const old = source.directedExit(code, shared);
      const mapped = projectArm(target, source, grid, code, shared);
      if (mapped === undefined) break;
      exits.push(mapped);
      shared = old.dir === 1 ? source.geo.starts[old.line + 1]! - 1 : source.geo.starts[old.line]!;
    }
    if (exits.length === m.junctionRoute.exits.length)
      preview.junctionRoute = { key: m.junctionRoute.key, exits };
  }
  // The lines it came by and takes next, which its lane and its corners are drawn from.
  const place = (vertex: number): [number, number] => [
    frame.x + source.geo.coords[vertex * 2]! * frame.scale,
    frame.y + source.geo.coords[vertex * 2 + 1]! * frame.scale,
  ];
  const [start, end] = lineEnds(source.geo, m.line, m.dir),
    [first, last] = lineEnds(target.geo, s.line, dir);
  if (m.entered) {
    for (const v of matchingVertices(target.geo, s.line, ...place(m.entered.vertex))) {
      preview.entered = {
        vertex: v,
        x: frame.x + m.entered.x * frame.scale,
        y: frame.y + m.entered.y * frame.scale,
        offset: m.entered.offset,
      };
      break;
    }
  }
  if (m.kind === 'vehicle' && !m.train) {
    const meet = (from: number, to: number) => {
      const [px, py] = place(from);
      const { coords } = target.geo;
      return Math.hypot(coords[to * 2]! - px, coords[to * 2 + 1]! - py) <= ADOPT.vertexSnap;
    };
    if (m.came !== undefined && (m.entered ? preview.entered : meet(start, first)))
      preview.came = projectArm(target, source, grid, m.came, m.entered?.vertex ?? start, true);
    if (m.next !== undefined && m.next >= 0 && meet(end, last))
      preview.next = projectArm(target, source, grid, m.next, end);
  }
  if (m.crossingWait) {
    const wait = m.crossingWait.waiting;
    const project = (p: { x: number; y: number; hx: number; hy: number }) => ({
      ...p,
      x: (frame.x + (m.x + p.x * source.perMeter) * frame.scale - preview.x) / target.perMeter,
      y: (frame.y + (m.y + p.y * source.perMeter) * frame.scale - preview.y) / target.perMeter,
    });
    preview.crossingWait = {
      commitments: m.crossingWait.commitments,
      waiting: wait && { ...wait, poses: wait.poses.map(project), start: wait.start.map(project) },
    };
  }
  if (m.routing) {
    preview.routing = {
      seed: m.routing.seed,
      turns: m.routing.turns,
      signal: m.routing.signal,
      indicating: false,
    };
    const crew = m.service?.next,
      on = crew?.life === target ? crew.streets.indexOf(s.line * 2 + (dir === 1 ? 0 : 1)) : -1;
    if (on >= 0)
      preview.routing = {
        ...preview.routing,
        route: { from: m.routing.turns, exits: crew!.streets.slice(on + 1) },
      };
    const plan = m.routing.plan;
    const exitId = plan && source.geo.lineIds?.[plan.exit >> 1];
    if (plan && exitId && plan.line === m.line && plan.dir === m.dir) {
      const vertex = dir === 1 ? target.geo.starts[s.line + 1]! - 1 : target.geo.starts[s.line]!;
      const px = frame.x + source.geo.coords[plan.vertex * 2]! * frame.scale;
      const py = frame.y + source.geo.coords[plan.vertex * 2 + 1]! * frame.scale;
      if (
        Math.hypot(target.geo.coords[vertex * 2]! - px, target.geo.coords[vertex * 2 + 1]! - py) <=
        ADOPT.vertexSnap
      ) {
        const oldLine = plan.exit >> 1,
          oldDir = plan.exit & 1 ? -1 : 1;
        const oldVertex =
          plan.target?.vertex ??
          (oldDir === 1 ? source.geo.starts[oldLine]! : source.geo.starts[oldLine + 1]! - 1);
        const [hx, hy] = source.endHeading(plan.exit, oldVertex);
        mappedPlan: for (const line of grid.linesNear(
          target.geo.coords[vertex * 2]!,
          target.geo.coords[vertex * 2 + 1]!,
          ADOPT.vertexSnap,
        )) {
          if (target.geo.lineIds?.[line] !== exitId) continue;
          for (const direction of [1, -1] as const) {
            const ref = target.directedExit(line * 2 + (direction === 1 ? 0 : 1), vertex);
            const to = ref.vertex + direction;
            if (to < target.geo.starts[line]! || to >= target.geo.starts[line + 1]!) continue;
            if (
              target.geo.coords[ref.vertex * 2] !== target.geo.coords[vertex * 2] ||
              target.geo.coords[ref.vertex * 2 + 1] !== target.geo.coords[vertex * 2 + 1]
            )
              continue;
            const [dx, dy] = target.endHeading(line * 2 + (direction === 1 ? 0 : 1), ref.vertex);
            if (
              dx * hx + dy * hy <= 0 ||
              (target.geo.oneway?.[line] && target.geo.oneway[line] !== direction)
            )
              continue;
            preview.routing = {
              ...preview.routing,
              indicating: m.routing.indicating,
              plan: {
                ...plan,
                line: s.line,
                dir,
                vertex,
                exit: line * 2 + (direction === 1 ? 0 : 1),
                target: ref,
              },
            };
            break mappedPlan;
          }
        }
      }
    }
  }
  if (m.train)
    preview.train = {
      ...m.train,
      trail: m.train.trail.map((value, i) => (i % 2 ? frame.y : frame.x) + value * frame.scale),
      stopX: frame.x + m.train.stopX * frame.scale,
      stopY: frame.y + m.train.stopY * frame.scale,
      edge: false,
    };
  const steered =
    m.chosenLane !== undefined || m.lat !== undefined || m.latYaw !== undefined || !!m.maneuver;
  /** How far from where it was drawn it would be, m. */
  const apart = () => {
    const at = target.pose(preview, undefined, stopped);
    return Math.hypot(at.x - oldX, at.y - oldY) / target.perMeter;
  };
  // The other tile may not know all that moved it across the road here (the line it came by, or
  // something in its way), so it steers back from where it was.
  const hop = steered || m.kind !== 'vehicle' || m.train ? 0 : apart();
  if (steered || hop > ADOPT.apartM) {
    // Lane intent remaps by fraction; metre-valued displacement never scales with tile units.
    // Rebase against the destination's routed lane to retain the accepted physical pose.
    preview.lat = undefined;
    const offset =
      ((oldX - preview.x) * -preview.hy + (oldY - preview.y) * preview.hx) / target.perMeter;
    preview.lat = offset - target.offsetOf(preview, stopped);
    const layout = target.directionalLanes(preview.line);
    const chosen = Math.min(
      layout.count - 1,
      Math.floor((preview.chosenLane ?? preview.lane) * layout.count),
    );
    const state = preview.maneuver;
    if (!state) {
      if (Math.abs(preview.lat) <= 1e-8) preview.lat = undefined;
      if (preview.lat !== undefined || preview.latYaw !== undefined) {
        preview.maneuver = {
          kind: 'return',
          target: preview.chosenLane ?? preview.lane,
          returning: true,
        };
        if (preview.lat !== undefined) preview.laneSignal = preview.lat > 0 ? 'left' : 'right';
      }
    } else if (state.corridor !== undefined) {
      const boundary =
        layout.count === 1
          ? 1
          : Math.max(1, Math.min(layout.count - 1, Math.round(state.corridor * layout.count)));
      const fit = target.filterCorridor(preview, {
        ...state,
        kind: 'filter',
        corridor: boundary / layout.count,
      });
      preview.maneuver = fit
        ? { ...fit.maneuver, kind: state.kind }
        : {
            ...state,
            kind: 'return',
            target: preview.chosenLane ?? preview.lane,
            corridor: undefined,
            returning: true,
          };
    } else if (state.kind === 'pass' && layout.count > 1) {
      // It uses the other lane of its own side from here on.
      preview.maneuver = {
        kind: 'return',
        target: preview.chosenLane ?? preview.lane,
        returning: true,
      };
    } else if (
      state.kind === 'lane' &&
      (layout.count === 1 ||
        Math.min(layout.count - 1, Math.floor(state.target * layout.count)) === chosen)
    ) {
      preview.maneuver = {
        ...state,
        kind: 'return',
        target: preview.chosenLane ?? preview.lane,
        returning: true,
      };
    }
  }
  // Partway round a corner that is no help, so there it goes on as it did.
  if (hop > ADOPT.apartM && apart() >= hop)
    preview.lat = preview.maneuver = preview.laneSignal = undefined;
  if (m.kind === 'boat' && m.boatShift !== undefined)
    preview.boatShift =
      ((oldX - preview.x) * -preview.hy + (oldY - preview.y) * preview.hx) / target.perMeter;
  const pose = target.pose(preview, undefined, stopped);
  if (
    !m.train &&
    (Math.hypot(pose.x - oldX, pose.y - oldY) > reach ||
      pose.hx * oldPose.hx + pose.hy * oldPose.hy < bearing)
  ) {
    options.reject?.('pose');
    return;
  }
  if (m.kind === 'person') {
    const before = source.groundBodies(m),
      after = target.groundBodies(preview);
    const ratio = (frame.scale * source.perMeter) / target.perMeter;
    if (
      before.length !== after.length ||
      after.some((b, i) => {
        const a = before[i]!;
        return (
          Math.hypot(
            b.x - frame.x / target.perMeter - a.x * ratio,
            b.y - frame.y / target.perMeter - a.y * ratio,
          ) > 2 || b.hx * a.hx + b.hy * a.hy < bearing
        );
      })
    ) {
      options.reject?.('pose');
      return;
    }
  }
  copyVehicleEffects(m, preview);
  return preview;
}

/** Stable nearest replacement: candidates are grouped once for a destination transaction. */
export function nearestReplacement<T>(
  candidates: ReadonlySet<T>,
  point: { x: number; y: number },
  position: (item: T) => { x: number; y: number },
) {
  let selected: T | undefined,
    nearest = Infinity;
  for (const item of candidates) {
    const p = position(item);
    const distance = (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
    if (distance < nearest) {
      nearest = distance;
      selected = item;
    }
  }
  return selected;
}

export function walkingBefore(
  target: TileLife,
  source: TileLife,
  mover: Mover,
  preview: Mover,
): Mover {
  const f = frameBetween(source.tile, target.tile);
  const x = f.x + mover.x * f.scale,
    y = f.y + mover.y * f.scale;
  const wait = preview.crossingWait?.waiting;
  const shift = (p: { x: number; y: number; hx: number; hy: number }) => ({
    ...p,
    x: p.x + (preview.x - x) / target.perMeter,
    y: p.y + (preview.y - y) / target.perMeter,
  });
  return {
    ...preview,
    x,
    y,
    hx: mover.hx,
    hy: mover.hy,
    crossingWait: preview.crossingWait && {
      ...preview.crossingWait,
      waiting: wait && { ...wait, poses: wait.poses.map(shift), start: wait.start.map(shift) },
    },
  };
}

export function walkingTransfer(target: TileLife, source: TileLife, mover: Mover, preview: Mover) {
  const f = frameBetween(source.tile, target.tile),
    ratio = (f.scale * source.perMeter) / target.perMeter;
  const before = source.groundBodies(mover),
    after = target.groundBodies(preview);
  return after.every((b, i) => {
    const a = before[i]!;
    return target.scenes.walkable(
      { x: f.x + a.x * ratio * target.perMeter, y: f.y + a.y * ratio * target.perMeter },
      { x: b.x * target.perMeter, y: b.y * target.perMeter },
    );
  });
}
