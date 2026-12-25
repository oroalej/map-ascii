/** The lanes of a street: which there are, who is in them, and moving from one to another. */
import { FOLLOW, frontClearance, laneOffset, TERMINAL } from '../config';
import { laneIndex } from '../lane-choice';
import { stoppingReach } from '../motion';
import { type CraftType, VEHICLES } from '../vehicles';
import type { Mover } from './actors';
import { routeLane } from './lanes';
import { lastVertex, shiftedOffset } from './lines';
import type { TileLife } from './tile-life';

export function terminalReach(velocity: number, length: number, brake: number) {
  return stoppingReach(velocity, brake, frontClearance(length), TERMINAL.pad);
}

/** A vehicle's lane `FOLLOW.laneAheadM` further along its line, m right of centre. */
export function laneAhead(life: TileLife, m: Mover): number {
  const length = life.lineLength(m.line) / life.perMeter;
  const at = Math.min(length, life.travelled(m) + FOLLOW.laneAheadM);
  const next = m.routing?.plan?.exit ?? m.next;
  return (
    shiftedOffset(life, m, routeLane(life, m, m.line, m.dir, at, m.came, next, m.entered)) +
    (m.lat ?? 0)
  );
}

/**
 * Which of `line`'s lanes a vehicle takes, 0 to 1. Where the road runs on with other lanes than
 * here, it is the one straight ahead, so nobody swerves across. At a turn the corner takes it in.
 */
export function laneOf(life: TileLife, m: Mover, line: number): number {
  const lane = life.supposedLane ?? m.chosenLane ?? m.lane;
  if (line === m.line || m.kind !== 'vehicle' || !m.vehicle) return lane;
  if (m.laneBefore !== undefined && m.came !== undefined && m.came >> 1 === line)
    return m.laneBefore;
  return laneAcross(life, m.vehicle, m.line, line, lane);
}

/** The lane of line `to` that lies ahead of `lane` on line `from`. */
function laneAcross(
  life: TileLife,
  vehicle: CraftType,
  from: number,
  to: number,
  lane: number,
): number {
  const { width, curb } = VEHICLES[vehicle],
    count = life.directionalLanes(to).count;
  const here = life.geo.oneway?.[from] ?? 0,
    there = life.geo.oneway?.[to] ?? 0;
  if (curb || count < 2) return lane;
  if (count === life.directionalLanes(from).count && !here === !there) return lane;
  if (!runsOn(life, from, to)) return lane;
  const offset = laneOffset(life.roadWidth(from), width, lane, false, here);
  const away = (index: number) =>
    Math.abs(laneOffset(life.roadWidth(to), width, (index + 0.5) / count, false, there) - offset);
  let best = laneIndex(lane, count);
  // Of two as near, the right one.
  for (let index = count - 1; index >= 0; index--)
    if (away(index) < away(best) - 1e-6) best = index;
  return best === laneIndex(lane, count) ? lane : (best + 0.5) / count;
}

/** Whether two lines meet end to end and run on roughly straight. */
function runsOn(life: TileLife, a: number, b: number): boolean {
  const key = Math.min(a, b) * life.geo.kinds.length + Math.max(a, b);
  let known = life.runs.get(key);
  if (known !== undefined) return known;
  const { coords } = life.geo;
  known = false;
  for (const i of [0, 1])
    for (const j of [0, 1]) {
      const v = i ? lastVertex(life, a) : life.first(a),
        w = j ? lastVertex(life, b) : life.first(b);
      if (coords[v * 2] !== coords[w * 2] || coords[v * 2 + 1] !== coords[w * 2 + 1]) continue;
      const [ax, ay] = life.endHeading(a * 2 + i),
        [bx, by] = life.endHeading(b * 2 + j);
      if (-ax * bx - ay * by > Math.cos(Math.PI / 4)) known = true;
    }
  life.runs.set(key, known);
  return known;
}

/** Has a vehicle that goes on into `line` take the lane there that lies ahead of it. */
export function takeLane(life: TileLife, m: Mover, line: number) {
  if (m.kind !== 'vehicle' || !m.vehicle || line === m.line) return;
  const lane = m.chosenLane ?? m.lane,
    next = laneOf(life, m, line);
  if (m.maneuver) {
    const target = laneAcross(life, m.vehicle, m.line, line, m.maneuver.target);
    if (target !== m.maneuver.target) m.maneuver = { ...m.maneuver, target };
  }
  const lanes = life.directionalLanes(m.line).count;
  m.laneBefore = next !== lane || lanes !== life.directionalLanes(line).count ? lane : undefined;
  if (next !== lane) m.chosenLane = next;
}

/** A vehicle's ordinary lane on `line`, m right of centre. */
export function mergeLane(life: TileLife, m: Mover, line = m.line): number {
  return laneMiddle(life, m.vehicle!, line, laneOf(life, m, line));
}

/** Where a craft drives in a lane of `line` that nothing bends, m right of centre. */
export function laneMiddle(life: TileLife, vehicle: CraftType, line: number, lane: number): number {
  const { width, curb } = VEHICLES[vehicle];
  return laneOffset(life.roadWidth(line), width, lane, curb, life.geo.oneway?.[line] ?? 0);
}

/** Whether a street that one can go on into at the end of a line has fewer lanes than that line. */
export function lanesEnd(life: TileLife, line: number, dir: 1 | -1): boolean {
  const code = line * 2 + (dir === 1 ? 1 : 0);
  let ends = life.laneEnds.get(code);
  if (ends === undefined) {
    const { count } = life.directionalLanes(line);
    ends =
      count > 1 &&
      life
        .exitOptions(
          { kind: 'vehicle', line, dir },
          dir === 1 ? lastVertex(life, line) : life.first(line),
        )
        .some((exit) => life.directionalLanes(exit >> 1).count < count);
    life.laneEnds.set(code, ends);
  }
  return ends;
}

/** Which lane of `line` a vehicle comes out in, and how far to the right of its own that lies, m. */
export function laneInto(life: TileLife, m: Mover, line: number): { lane: number; shift: number } {
  return {
    lane: laneIndex(laneOf(life, m, line), life.directionalLanes(line).count),
    shift: mergeLane(life, m, line) - mergeLane(life, m),
  };
}
