/** Trains: the track ahead, the cars behind, and who gets off. */
import { tileToLngLat } from '../../raster/tile-space';
import { TRAIN } from '../config';
import type { Pose } from '../curves';
import { inTile, LifeLine } from '../geometry';
import { VEHICLES } from '../vehicles';
import type { VisibleAgent } from '../visible-agent';
import { type Mover, trainLength } from './actors';
import { straightest } from './exits';
import { lastVertex, segment } from './lines';
import type { TileLife } from './tile-life';

/**
 * The point `distance` along a polyline (x, y pairs), and the heading there, pointing back
 * toward the polyline's start; null past its end.
 */
export function alongTrail(
  points: readonly number[],
  distance: number,
): { x: number; y: number; hx: number; hy: number } | null {
  let left = distance;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!];
    const length = Math.hypot(bx - ax, by - ay);
    if (length === 0) continue;
    if (left <= length) {
      const t = left / length;
      const [hx, hy] = [(ax - bx) / length, (ay - by) / length];
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, hx, hy };
    }
    left -= length;
  }
  return null;
}

/** A polyline (x, y pairs) cut to its first `length`. */
export function cutTrail(points: readonly number[], length: number): number[] {
  const out = points.slice(0, 2);
  let left = length;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!];
    const segment = Math.hypot(bx - ax, by - ay);
    if (segment >= left) {
      const t = segment === 0 ? 0 : left / segment;
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
      return out;
    }
    out.push(bx, by);
    left -= segment;
  }
  return out;
}

/** Move a train on `distance` tile units, leaving breadcrumbs for its cars. */
export function moveTrain(life: TileLife, m: Mover, distance: number) {
  const train = m.train!;
  const crumb = TRAIN.crumb * life.perMeter;
  let moved = 0;
  for (let left = distance; left > 0 && !train.reverse && !train.edge; left -= crumb) {
    const [px, py] = [m.x, m.y];
    moved += life.advance(m, Math.min(left, crumb));
    const [tx, ty] = train.trail.length ? [train.trail[0]!, train.trail[1]!] : [px, py];
    if (train.trail.length === 0 || Math.hypot(m.x - tx, m.y - ty) >= crumb) {
      train.trail.unshift(px, py);
    }
  }
  // Keep only as much track as the cars need.
  const keep = (trainLength(train.cars) + 2 * TRAIN.crumb) * life.perMeter;
  const { trail } = train;
  let length = trail.length ? Math.hypot(m.x - trail[0]!, m.y - trail[1]!) : 0;
  for (let i = 0; i + 3 < trail.length; i += 2) {
    if (length > keep) {
      trail.length = i + 2;
      break;
    }
    length += Math.hypot(trail[i + 2]! - trail[i]!, trail[i + 3]! - trail[i + 1]!);
  }
  return moved;
}

/** `TileLife.projectRail`. */
export function projectRail(life: TileLife, m: Mover): Mover | undefined {
  const c = life.geo.coords;
  let best = TRAIN.handover * life.perMeter;
  let result: Mover | undefined;
  for (let line = 0; line < life.geo.kinds.length; line++) {
    if (life.geo.kinds[line] !== LifeLine.rail) continue;
    for (let v = life.first(line); v < lastVertex(life, line); v++) {
      const x = c[v * 2]!,
        y = c[v * 2 + 1]!,
        dx = c[(v + 1) * 2]! - x,
        dy = c[(v + 1) * 2 + 1]! - y;
      const length = Math.hypot(dx, dy);
      if (!length) continue;
      const t = Math.max(0, Math.min(1, ((m.x - x) * dx + (m.y - y) * dy) / (length * length)));
      const distance = Math.hypot(m.x - x - t * dx, m.y - y - t * dy);
      if (distance > best || (result && distance === best)) continue;
      best = distance;
      const dir = m.hx * dx + m.hy * dy >= 0 ? 1 : -1;
      result = {
        ...m,
        line,
        from: dir === 1 ? v : v + 1,
        dir,
        d: (dir === 1 ? t : 1 - t) * length,
        x: x + t * dx,
        y: y + t * dy,
        hx: (dir * dx) / length,
        hy: (dir * dy) / length,
      };
    }
  }
  return result;
}

/** `TileLife.trackAhead`. */
export function trackAhead(
  life: TileLife,
  m: Mover,
  reach: number,
  visit: (p: Pose & { distance: number }) => void,
  owns?: (p: { x: number; y: number }) => boolean,
) {
  const cursor = { ...m },
    c = life.geo.coords;
  let distance = 0,
    end = false,
    edge = false;
  const place = () => {
    const to = cursor.from + cursor.dir,
      length = segment(life, cursor.from, to);
    cursor.hx = length ? (c[to * 2]! - c[cursor.from * 2]!) / length : cursor.hx;
    cursor.hy = length ? (c[to * 2 + 1]! - c[cursor.from * 2 + 1]!) / length : cursor.hy;
    cursor.x = c[cursor.from * 2]! + cursor.hx * cursor.d;
    cursor.y = c[cursor.from * 2 + 1]! + cursor.hy * cursor.d;
  };
  place();
  visit({ x: cursor.x, y: cursor.y, hx: cursor.hx, hy: cursor.hy, distance });
  for (let guard = 0; guard < 2048 && distance < reach; guard++) {
    const to = cursor.from + cursor.dir,
      length = segment(life, cursor.from, to);
    const step = Math.min(
      TRAIN.crumb * life.perMeter,
      reach - distance,
      Math.max(0, length - cursor.d),
    );
    cursor.d += step;
    distance += step;
    place();
    visit({ x: cursor.x, y: cursor.y, hx: cursor.hx, hy: cursor.hy, distance });
    if (!inTile(cursor) || (owns && !owns(cursor))) {
      edge = true;
      break;
    }
    if (cursor.d >= length - 1e-9) {
      cursor.from = to;
      cursor.d = 0;
      if (to === (cursor.dir === 1 ? lastVertex(life, cursor.line) : life.first(cursor.line))) {
        const options = life.exitOptions(cursor, to);
        if (!options.length) {
          end = true;
          break;
        }
        const code = straightest(life, cursor, options);
        cursor.line = code >> 1;
        cursor.dir = code & 1 ? -1 : 1;
        cursor.from = cursor.dir === 1 ? life.first(cursor.line) : lastVertex(life, cursor.line);
      }
    }
  }
  return { cursor, distance, end, edge };
}

/**
 * A train at the end of the track heads back the way it came: its head moves to where its
 * tail was, and the track it stood on is now behind it.
 */
export function reverseTrain(life: TileLife, m: Mover) {
  const train = m.train!;
  const length = trainLength(train.cars) * life.perMeter;
  const body = cutTrail([m.x, m.y, ...train.trail], length);
  train.reverse = false;
  // `turn` already pointed it back along the line.
  life.advance(m, length);
  const back: number[] = [];
  for (let i = body.length - 2; i >= 0; i -= 2) back.push(body[i]!, body[i + 1]!);
  train.trail = back.slice(2);
}

/** Whether a train has come to a station it hasn't just stopped at (and if so, stops there). */
export function atStation(life: TileLife, m: Mover, remaining: number): boolean {
  const train = m.train!;
  const { stations } = life.geo;
  const reach = TRAIN.stationReach * life.perMeter;
  // Pulling out of its last stop; once well clear of it, it may stop there again on its way
  // back.
  if (Math.hypot(m.x - train.stopX, m.y - train.stopY) < TRAIN.stationGap * life.perMeter) {
    return false;
  }
  train.stopX = train.stopY = NaN;
  if (remaining > life.perMeter) return false;
  for (let i = 0; i < stations.length; i += 2) {
    if (Math.hypot(stations[i]! - m.x, stations[i + 1]! - m.y) <= reach) {
      train.stopX = m.x;
      train.stopY = m.y;
      return true;
    }
  }
  return false;
}

/** A train's cars to draw, front to back, each on the track behind the head. */
export function trainCars(life: TileLife, m: Mover): VisibleAgent[] {
  const { tile, perMeter } = life;
  const trail = [m.x, m.y, ...m.train!.trail];
  const out: VisibleAgent[] = [];
  let back = 0;
  for (const car of m.train!.cars) {
    const { length } = VEHICLES[car];
    // It stands on the track near its front and near its rear: where the track has a corner it turns
    // little by little, and its ends don't swing round at once.
    const [front, rear] = [TRAIN.bogies, 1 - TRAIN.bogies].map((share) =>
      alongTrail(trail, (back + share * length) * perMeter),
    );
    back += length + TRAIN.coupling;
    if (!front || !rear) break;
    const [dx, dy] = [front.x - rear.x, front.y - rear.y];
    const [x, y] = [(front.x + rear.x) / 2, (front.y + rear.y) / 2];
    const a = perMeter / (Math.hypot(dx, dy) || 1);
    const [lng, lat] = tileToLngLat(tile, { x, y });
    out.push({
      kind: 'train',
      lng,
      lat,
      ahead: tileToLngLat(tile, { x: x + dx * a, y: y + dy * a }),
      side: tileToLngLat(tile, { x: x - dy * a, y: y + dx * a }),
      vehicle: car,
      paint: m.paint,
      flap: 0,
    });
  }
  return out;
}
