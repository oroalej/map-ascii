/**
 * The places where a city's public transport is known to wait (`life.crowds.stands` of its pack), and
 * who comes there for a ride: along the streets from doors nearby, to the end of the line.
 */
import type { RuntimeStand } from '@atlas/shared';
import { between, clamp, dist, lerp, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import { VEHICLES, type CraftType } from '../vehicles';
import { onFoot, type Afoot, type Figure } from './afoot';
import { alone, family } from './company';
import type { Goal } from './goals';
import type { CrowdNet, View } from './net';
import {
  doorsBy,
  onward,
  placeIn,
  spacing,
  STANDS,
  waitsAt,
  type Lane,
  type Stand,
} from './stands';
import { legsBetween, pickGoal, sendAlong, trailTo, type Stream } from './streams';
import { pointOn } from './streets';
import type { CrowdWalkers, Trip } from './walkers';

export const MARKED = {
  /** The street of a stand is no farther from the middle of it than this, m. */
  street: 14,
  /** Where a corner leaves no room to drive off, the line begins so much farther back, m, each try. */
  back: 1,
  /**
   * As these are often right by a corner they get into their lane sooner than others, m on, or up to
   * `later` m after that where they can't there.
   */
  joins: 6,
  later: 8,
  /**
   * In a street with more than one lane that way they stand at the curb and not beside the street, so
   * far in, m, if trucks and buses still get by. Where a wall stands right by it they go in farther,
   * by so much each try, but never nearer than `clear` to where cars and jeepneys drive.
   */
  inset: { most: 1, step: 0.25, clear: 0.15 },
  /** Lines of the map's own keep so far away, m: those of tricycles, and all the others. */
  clears: { tricycle: 170, others: 40 },
  /** So many get into one before it leaves; with fewer, but this many, it does after so long, s. */
  seats: { tricycle: 4, jeepney: 16 },
  leaves: { tricycle: { with: 1, after: 45 }, jeepney: { with: 6, after: 100 } },
  /** While a line is open it is meant to be no shorter than this, of what there is room for. */
  least: 0.6,
  /** With less than that another one comes in from out of view, once in so long, s. */
  sends: 14,
  /** How long from one passenger to the next, s: while it is quiet, in a rush, in the rain. */
  every: {
    tricycle: { quiet: [14, 30], rush: [6, 13], rain: [5, 11] },
    jeepney: { quiet: [6, 14], rush: [3, 7], rain: [3, 7] },
  },
  /** How many stand there before no more come, and how many stood there before anybody looked. */
  most: { quiet: 4, rush: 10, night: 1 },
  before: { quiet: 1.5, rush: 7, rain: 8, night: 0 },
  /** They come by so many ways, no farther than this, m, and that many are tried. */
  ways: 3,
  tries: 14,
  from: [25, 170],
  pace: [1.1, 1.5],
  /** They walk past the line so far behind it, m from the carriageway, the best first. */
  past: [3.5, 2.9],
} as const;
const WORLD = { z: 0, x: 0, y: 0 };

/** The middle of each of them, in the frame of the streets. */
export const middlesOf = ({ plan }: CrowdNet, stands: readonly RuntimeStand[]): Point[] =>
  stands.map(({ from, to }) => {
    const [a, b] = [from, to].map(([lng, lat]) =>
      plan.from(WORLD, lngLatToTile(WORLD, lng, lat)),
    ) as [Point, Point];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  });

/** Those whose street is there. */
export const markedIn = (net: CrowdNet, middles: readonly Point[]): Goal[] =>
  middles.flatMap((at, stand) => {
    const place = net.streets.nearest(at, MARKED.street);
    return place ? [{ ...at, kind: 'stand' as const, radius: 0, place, stand }] : [];
  });

/**
 * The line there: as long as the pack has it, and as near to where that ends as they can drive off
 * from (`leaves`, by where the first one stands and where it gets into its lane: which lane that is).
 */
export function markedStand(
  net: CrowdNet,
  { place, x, y }: Goal,
  { mode, from, to, side }: RuntimeStand,
  leaves: (
    first: Point & { hx: number; hy: number },
    lane: ReturnType<typeof onward>,
  ) => Lane | undefined,
): Stand | undefined {
  const [a, b] = [from, to].map(([lng, lat]) =>
    net.plan.from(WORLD, lngLatToTile(WORLD, lng, lat)),
  ) as [Point, Point];
  const long = dist(a, b) || 1,
    on = pointOn(place.link, place.at),
    along = ((b.x - a.x) * on.hx + (b.y - a.y) * on.hy) / long;
  // Another street than the one that it lies along.
  if (Math.abs(along) < 0.8) return;
  const { link, at } =
    along > 0 ? place : { link: place.link.back, at: place.link.length - place.at };
  const { length, width } = VEHICLES[mode],
    room = spacing(mode),
    most = Math.max(1, Math.round(long / room));
  const stand = { craft: mode, link, side: side === 'left' ? -1 : 1 } as const;
  const lie = (head: number, inset = 0) => {
    const p = placeIn({ ...stand, head, inset }, 0);
    return net.ground.at(p, width - 0.1, p, length - 0.2);
  };
  /** Whether one can stand there: beside the street, or by a wall when that far in. */
  const stands = (head: number, inset: number) => {
    const beside = lie(head);
    return beside === 'open' || (beside === 'wall' && inset > 0 && lie(head, inset) === 'street');
  };
  const slotsAt = (head: number, inset: number) => {
    let slots = 0;
    while (slots < most && head - slots * room > length / 2 && stands(head - slots * room, inset))
      slots++;
    return slots;
  };
  const first = Math.min(at + long / 2, link.length) - length / 2;
  for (let head = first; head > Math.max(at - long / 2, length / 2); head -= MARKED.back) {
    if (lie(head) === 'street' || lie(head) === 'shut') continue;
    const p = placeIn({ ...stand, head }, 0);
    let joins: number = MARKED.joins,
      lane: Lane | undefined;
    while (joins <= MARKED.joins + MARKED.later && !(lane = leaves(p, onward(link, head + joins))))
      joins += 2;
    if (!lane) continue;
    const here = { ...stand, head, joins },
      free = freeBeside(net, here, lane, long, ['car', 'jeepney']),
      { most: usual, step } = MARKED.inset;
    let inset = Math.min(usual, free, freeBeside(net, here, lane, long, ['truck', 'bus'])),
      slots = slotsAt(head, inset);
    for (let more = inset + step; more <= free && slots < most; more += step) {
      const many = slotsAt(head, more);
      if (many > slots) [inset, slots] = [more, many];
    }
    if (!slots) continue;
    const doors = doorsBy(net, link, head, stand.side),
      it: Stand = { ...stand, head, joins, inset, slots, doors, at: { x, y } };
    // Beside and before the first one where those behind it would stand in a wall.
    const front = { ...it, ahead: true },
      open = (one: Stand) => [1, 3, 5].every((i) => net.ground.at(waitsAt(one, i)) === 'open');
    return !open(it) && open(front) ? front : it;
  }
  return;
}

/** How far in the street a line may stand, m, before any of these that drives by in the nearest lane. */
function freeBeside(
  net: CrowdNet,
  stand: Pick<Stand, 'craft' | 'link' | 'side' | 'head' | 'joins'>,
  { life, line, dir, at, length }: Lane,
  long: number,
  vehicles: readonly CraftType[],
): number {
  const { head, joins, side, link } = stand;
  // On the left of a street that goes both ways others come towards them.
  if (life.directionalLanes(line).count < 2 || (side < 0 && !life.geo.oneway?.[line])) return 0;
  let edge = 0;
  for (let back = 0; back <= long; back += 3)
    for (const vehicle of vehicles) {
      const on = Math.max(0, at - joins - back),
        seed = life.placeSeed(
          {
            ...{ kind: 'vehicle', vehicle, paint: VEHICLES[vehicle].paints[0]!, line, dir },
            ...{ from: 0, d: 0, x: 0, y: 0, hx: 1, hy: 0, speed: 0, pause: 0, rank: 0 },
            ...{ lane: side === 1 ? 0.95 : 0.05 },
          },
          (dir === 1 ? on : length - on) * life.perMeter,
        );
      if (!seed) continue;
      const { x, y } = net.plan.from(life.tile, life.pose(seed)),
        middle = onward(link, head - back),
        off = (y - middle.y) * middle.hx - (x - middle.x) * middle.hy;
      edge = Math.max(edge, off * side + VEHICLES[vehicle].width / 2);
    }
  return Math.max(0, link.width / 2 + STANDS.curb - edge - MARKED.inset.clear);
}

/** What hour it is for those who come: `open` while the lines are there; `most`: so many wait at once. */
type Hour = { rush: number; wet: boolean; open: boolean; most?: number | undefined };

/** Those who come for a ride to one of these stands. */
export class Comers {
  private readonly ways: Stream[] = [];
  private tries = 0;
  private next = 0;
  /** Nobody has looked yet: some are on their way already. */
  private early = true;
  /** For which streets the ways are, and where they end there. */
  private known?: CrowdNet['streets'];
  private goal?: Goal | undefined;

  constructor(
    private readonly stand: Stand,
    private readonly walkers: CrowdWalkers,
    private readonly rng: () => number,
    private readonly label: string,
    /** Whoever is on the way there does this at the end of it. */
    private readonly then: NonNullable<Trip['then']>,
  ) {}

  /** Those who stood there before anybody looked. */
  before({ rush, wet, open, most }: Hour): Afoot[] {
    const { quiet, rush: full, rain, night } = MARKED.before;
    const many = !open ? night : (most ?? (wet ? rain : lerp(quiet, full, clamp(rush))));
    return Array.from(
      { length: Math.min(most ?? Infinity, Math.round(many * (0.7 + 0.6 * this.rng()))) },
      (_, i) => this.waiting(waitsAt(this.stand, i), this.somebody()),
    );
  }

  /** `waits`: how many are in line. */
  step(
    dt: number,
    { rush, wet, open, most: room }: Hour,
    waits: number,
    net: CrowdNet,
    view: View,
  ) {
    const { rng, stand, walkers, ways } = this;
    if (this.known !== net.streets) {
      // With another tile there are more ways. Those that are known still lead there.
      this.early = !this.known;
      this.known = net.streets;
      this.goal = this.goalIn(net);
      this.tries = 0;
    }
    if (ways.length < MARKED.ways && this.tries < MARKED.tries) {
      this.tries++;
      const way = this.way(net);
      if (way) {
        ways.push(way);
        const many = this.early && open ? (wet ? 2 : Math.round(lerp(1, 2, clamp(rush)))) : 0;
        for (let i = 0; i < many; i++) sendAlong(walkers, way, this.somebody(wet), rng, true);
      }
    }
    if ((this.next -= dt) > 0) return;
    const every = MARKED.every[stand.craft === 'jeepney' ? 'jeepney' : 'tricycle'],
      { quiet, rush: full, night } = MARKED.most;
    this.next = wet
      ? between(every.rain, rng())
      : lerp(between(every.quiet, rng()), between(every.rush, rng()), clamp(rush));
    // The last jeepneys and vans have left by then.
    const most = !open
      ? stand.craft === 'jeepney' || stand.craft === 'van'
        ? 0
        : night
      : room !== undefined
        ? room
        : wet
          ? full
          : Math.round(lerp(quiet, full, clamp(rush)));
    // Whoever stands by a wall until the rain is over doesn't come for now.
    const coming = walkers.all.filter(
      ({ then, phase }) => then === this.then && phase !== 'aside' && phase !== 'stands',
    ).length;
    const way = ways[Math.floor(rng() * ways.length)];
    if (!way || waits + coming >= most || view.shuts(way.trail)) return;
    sendAlong(walkers, way, this.somebody(wet), rng);
  }

  private somebody(wet = false) {
    const { rng, label } = this,
      seed = Math.floor(rng() * 2 ** 31);
    const company = rng() < 0.2 ? family(seed).slice(0, 3) : alone(seed);
    return { company, seed, label, pace: between(MARKED.pace, rng()), rank: rng(), umbrella: wet || rng() < 0.7 }; // prettier-ignore
  }
  waiting(
    at: Point,
    who: Omit<Figure, keyof Point | 'hx' | 'hy' | 'walked' | 'scene'> & { pace: number },
  ) {
    // prettier-ignore
    const { company, seed, rank, umbrella, pace } = who;
    const one = onFoot(at, { company, seed, rank, umbrella, pace, label: this.label, scene: 'line' }); // prettier-ignore
    if ('hx' in at) Object.assign(one, { hx: at.hx, hy: (at as Figure).hy });
    return one;
  }

  /** Where they get in line, in these streets. */
  private goalIn(net: CrowdNet): Goal | undefined {
    const { link, head, ahead } = this.stand,
      last = waitsAt(this.stand, 4),
      at = clamp(head + (ahead ? 4 : -4), 0.5, link.length - 0.5);
    const place = net.streets.nearest(onward(link, at), 3);
    return place && { ...last, kind: 'stand', radius: 0, place };
  }
  /** A way there from somewhere near, on the side of the street where the line is. */
  private way(net: CrowdNet): Stream | undefined {
    const { rng, stand, goal } = this;
    if (!goal) return;
    const { link, side, head, ahead, inset = 0 } = stand;
    const start =
      rng() < 0.6
        ? pickGoal(net.goals, stand.at, ['work', 'school', 'church', 'plaza'], rng())?.place
        : net.streets.nearest(
            { x: stand.at.x + (rng() - 0.5) * 320, y: stand.at.y + (rng() - 0.5) * 320 },
            60,
          );
    const legs = start && legsBetween(net, start, goal, false);
    const leg = legs?.at(-1);
    if (!leg) return;
    // The way may come up the street or down it.
    const end = pointOn(leg.link, leg.to),
      street = onward(link, head),
      up = end.hx * street.hx + end.hy * street.hy > 0;
    // By a wall there is no way past the line: they come from ahead of it.
    if (ahead && up) return;
    const trail = trailTo(net, legs, rng(), {
      side: up ? side : side === 1 ? -1 : 1,
      past: {
        last: stand.slots * spacing(stand.craft),
        beside: MARKED.past.map((by) => by - inset),
      },
    });
    if (!trail) return;
    const [near, far] = MARKED.from,
      { length } = trail;
    const out = trail.doors.filter(({ at }) => at < length - near - 5 && at > length - far);
    if (!out.length) return;
    return {
      ...{ trail, scene: 'line', out, in: [{ x: goal.x, y: goal.y, at: length, main: false }] },
      ...{ most: Infinity, left: Infinity, wait: 0, then: this.then },
    };
  }
}
