/** Where vehicles stand in line for passengers: on open ground beside a street, out of its traffic. */
import { clamp, dist, type Point } from '../../math';
import { inTile, LifeLine } from '../geometry';
import type { TileLife } from '../tile/tile-life';
import { VEHICLES } from '../vehicles';
import type { Goal } from './goals';
import type { CrowdNet } from './net';
import { pointOn, type Link, type Plan } from './streets';
import { doorFrom } from './trails';

/** Vans only wait in yards (yards.ts). */
export type Craft = 'tricycle' | 'jeepney' | 'pedicab' | 'van';
export const STANDS = {
  /** So many stand there at most, and a place for fewer than that is none. */
  slots: { tricycle: [4, 12], jeepney: [1, 2], pedicab: [2, 6], van: [1, 2] },
  /** How far they are from each other, and from the edge of the carriageway, m. */
  gap: 0.7,
  curb: 0.15,
  /** How far a stand is from where people come from, and from the next one, m. */
  reach: 95,
  /** Pedicabs wait in the side street right by the corner, m. */
  corner: 55,
  apart: 170,
  /** Whoever leaves needs so much of the street ahead, m, and joins it so far on. */
  ahead: 27,
  joins: 9,
  /** Nobody else stops for passengers so near to a line: beside it, and before and behind it, m. */
  others: { off: 4, room: 4 },
  /**
   * People wait for a ride so far behind the line, m from the carriageway, and so far apart; and so
   * far behind the door at the back of a jeepney.
   */
  queue: { off: 2.9, apart: 0.75, most: 10, door: 0.4 },
} as const;

/** The lane of a street that goes one way past a place, as the traffic knows it. */
export type Lane = {
  life: TileLife;
  line: number;
  dir: 1 | -1;
  /** m from where it begins, that way. */
  at: number;
  length: number;
};
export type Stand = {
  craft: Craft;
  link: Link;
  /** On the right (1) or the left (-1) of whoever drives that way. */
  side: 1 | -1;
  /** Where the first one stands, m along the street; the others are behind it. */
  head: number;
  /** How far on it joins the traffic, m. */
  joins: number;
  /** How far in the street they stand, where its lanes leave them room by the curb, m. */
  inset?: number;
  /** People wait beside the first one and before it, instead of behind it. */
  ahead?: boolean;
  slots: number;
  /** Doors nearby that passengers come from. */
  doors: readonly Point[];
  at: Point;
  /** Others are called from farther away: hardly any come by. */
  far?: boolean;
};

export const spacing = (craft: Craft) => VEHICLES[craft].length + STANDS.gap;
/** So far to the right of the middle of a street, m along it. */
export function beside(link: Link, at: number, off: number) {
  const { x, y, hx, hy } = pointOn(link, clamp(at, 0, link.length));
  return { x: x - hy * off, y: y + hx * off, hx, hy };
}
/** The middle of a street so far along it, or straight on from where this piece of it ends. */
export function onward(link: Link, at: number) {
  const p = beside(link, at, 0),
    over = Math.max(0, at - link.length);
  return { ...p, x: p.x + p.hx * over, y: p.y + p.hy * over };
}
/** Where one stands that is so far behind the first, m. */
export const placeIn = (
  { craft, link, side, head, inset = 0 }: Pick<Stand, 'craft' | 'link' | 'side' | 'head' | 'inset'>,
  back: number,
) =>
  beside(
    link,
    head - back,
    side * (link.width / 2 + STANDS.curb - inset + VEHICLES[craft].width / 2),
  );
/** Whether whoever stops at this curb would stand against the line, or in the way of the first one. */
export function alongside(stand: Stand, { x, y }: Point): boolean {
  const { craft, joins, slots } = stand,
    first = placeIn(stand, 0),
    [dx, dy] = [x - first.x, y - first.y],
    along = dx * first.hx + dy * first.hy,
    { off, room } = STANDS.others;
  return (
    Math.abs(dy * first.hx - dx * first.hy) < off &&
    along > -slots * spacing(craft) - room &&
    along < joins + room
  );
}
/** How far behind the middle of a vehicle one gets in, m. */
export const doorOf = (craft: Craft) =>
  craft === 'jeepney' ? VEHICLES[craft].length / 2 + STANDS.queue.door : 0;
/** Where the `i`th passenger waits: behind where one gets in, or from the middle of the first one on. */
export const waitsAt = ({ craft, link, side, head, inset = 0, ahead }: Stand, i: number) =>
  beside(
    link,
    ahead ? head + i * STANDS.queue.apart : head - doorOf(craft) - i * STANDS.queue.apart,
    side * (link.width / 2 + STANDS.queue.off - inset),
  );

export function laneAt(
  plan: Plan,
  tiles: Iterable<TileLife>,
  owns: (life: TileLife, p: Point) => boolean,
  p: Point,
  way: { hx: number; hy: number },
): Lane | undefined {
  let best: Lane | undefined;
  for (const life of tiles) {
    const q = plan.into(life.tile, p);
    if (inTile(q) && owns(life, q)) best = laneIn(life, q, way) ?? best;
  }
  return best;
}
/** The lane by a place in the frame of a tile, no farther off than so many m, as the tile has it. */
export function laneIn(
  life: TileLife,
  q: Point,
  way: { hx: number; hy: number },
  within = 12,
): Lane | undefined {
  let best: Lane | undefined,
    least = within * life.perMeter;
  const { kinds, starts, coords, oneway, navigationOnly } = life.geo;
  for (let line = 0; line < kinds.length; line++) {
    if (kinds[line]! > LifeLine.roadMinor || navigationOnly?.[line]) continue;
    for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
      const [ax, ay] = [coords[v * 2]!, coords[v * 2 + 1]!],
        [dx, dy] = [coords[v * 2 + 2]! - ax, coords[v * 2 + 3]! - ay],
        run = Math.hypot(dx, dy);
      if (!run) continue;
      const t = clamp(((q.x - ax) * dx + (q.y - ay) * dy) / (run * run)),
        off = Math.hypot(q.x - ax - dx * t, q.y - ay - dy * t),
        along = (dx * way.hx + dy * way.hy) / run;
      if (off >= least || Math.abs(along) < 0.9) continue;
      const dir = along > 0 ? 1 : -1;
      if (oneway?.[line] && oneway[line] !== dir) continue;
      least = off;
      const length = life.lineLength(line) / life.perMeter,
        at = (life.along[v]! + t * run) / life.perMeter;
      best = { life, line, dir, at: dir === 1 ? at : length - at, length };
    }
  }
  return best;
}

/** The streets that lead to a stand, nearest first, and how strongly it calls there, 0 to 1. */
export function leadingTo(stand: Stand): { link: Link; pull: number }[] {
  const found = new Map<Link, number>();
  let edge = [stand.link];
  for (let pull = 1; pull > 0.12 && edge.length; pull *= stand.far ? 0.87 : 0.7) {
    const before: Link[] = [];
    for (const link of edge) {
      if (found.has(link)) continue;
      found.set(link, pull);
      for (const { back } of link.from.links) if (back !== link.back) before.push(back);
    }
    edge = before;
  }
  return [...found].map(([link, pull]) => ({ link, pull }));
}

/** The doors along a street that those in line there are nearest to. */
export function doorsBy({ ground }: CrowdNet, link: Link, head: number, side: 1 | -1 = 1): Point[] {
  const doors: Point[] = [];
  for (let at = Math.max(1, head - 45); at < Math.min(link.length - 1, head + 14); at += 4) {
    const from = beside(link, at, side * (link.width / 2 + STANDS.queue.off));
    const door = doorFrom(from, { x: -from.hy * side, y: from.hx * side }, ground, 16);
    if (door) doors.push(door);
  }
  return doors;
}

/** The best place for a line near a goal, if there is one. */
export function standNear(
  net: CrowdNet,
  goal: Goal,
  craft: Craft,
  /** Whether traffic goes that way there, and one may stand. */
  suits: (at: Point & { hx: number; hy: number }) => boolean,
): Stand | undefined {
  const [least, most] = STANDS.slots[craft],
    step = spacing(craft) / 2,
    reach = craft === 'pedicab' ? STANDS.corner : STANDS.reach;
  let best: Omit<Stand, 'doors' | 'at'> | undefined,
    score = -Infinity;
  for (const one of net.streets.links) {
    // Main roads are closed to pedicabs.
    if (craft === 'pedicab' && one.main) continue;
    const near = Math.min(
      dist(one.from, goal),
      dist(one.to, goal),
      dist(pointOn(one, one.length / 2), goal),
    );
    if (near > reach || one.length < STANDS.ahead + least * 2 * step) continue;
    for (const link of [one, one.back]) {
      let open = 0;
      for (let at = step; at <= link.length - STANDS.ahead; at += step) {
        const place = placeIn({ craft, link, side: 1, head: at }, 0);
        const lie = net.ground.at(place, VEHICLES[craft].width - 0.1, place, step);
        open = lie === 'open' ? open + 1 : 0;
        const slots = Math.min(most, (open + 1) >> 1);
        if (slots < least) continue;
        const far = dist(place, goal);
        const worth = slots / most - far / reach;
        if (far > reach || worth <= score || !suits(place)) continue;
        // Right by one corner it is this street or none, so better one where somebody lives.
        if (craft === 'pedicab' && !doorsBy(net, link, at).length) continue;
        score = worth;
        best = { craft, link, side: 1, head: at, joins: STANDS.joins, slots };
      }
    }
  }
  if (!best) return;
  const doors = doorsBy(net, best.link, best.head);
  return doors.length ? { ...best, doors, at: placeIn(best, 0) } : undefined;
}
