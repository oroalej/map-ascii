/**
 * The places where a city's public transport is known to wait (`life.crowds.stands` of its pack), and
 * who comes there for a ride: along the streets from doors nearby, to the end of the line.
 */
import type { RuntimeStand } from '@atlas/shared';
import { between, clamp, dist, lerp, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import { VEHICLES } from '../vehicles';
import { onFoot, type Afoot, type Figure } from './afoot';
import { alone, family } from './company';
import type { Goal } from './goals';
import type { CrowdNet, View } from './net';
import { doorsBy, onward, placeIn, spacing, waitsAt, type Stand } from './stands';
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
 * from (`leaves`, by where the first one stands and where it gets into its lane).
 */
export function markedStand(
  net: CrowdNet,
  { place, x, y }: Goal,
  { mode, from, to, side }: RuntimeStand,
  leaves: (first: Point & { hx: number; hy: number }, lane: ReturnType<typeof onward>) => boolean,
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
  const open = (head: number) => {
    const p = placeIn({ ...stand, head }, 0);
    return net.ground.at(p, width - 0.1, p, length - 0.2) === 'open';
  };
  const first = Math.min(at + long / 2, link.length) - length / 2;
  for (let head = first; head > Math.max(at - long / 2, length / 2); head -= MARKED.back) {
    if (!open(head)) continue;
    const p = placeIn({ ...stand, head }, 0);
    let joins: number = MARKED.joins;
    while (joins <= MARKED.joins + MARKED.later && !leaves(p, onward(link, head + joins)))
      joins += 2;
    if (joins > MARKED.joins + MARKED.later) continue;
    let slots = 1;
    while (slots < most && head - slots * room > length / 2 && open(head - slots * room)) slots++;
    const doors = doorsBy(net, link, head, stand.side);
    return { ...stand, head, joins, slots, doors, at: { x, y } };
  }
  return;
}

/** What hour it is for those who come: `open` while the lines are there. */
type Hour = { rush: number; wet: boolean; open: boolean };

/** Those who come for a ride to one of these stands. */
export class Comers {
  private readonly ways: Stream[] = [];
  private tries = 0;
  private next = 0;
  /** Whoever is on the way there does this at the end of it. */
  private readonly then: NonNullable<Trip['then']>;

  constructor(
    private readonly stand: Stand,
    private readonly walkers: CrowdWalkers,
    private readonly rng: () => number,
    private readonly label: string,
    joins: (who: Afoot) => void,
  ) {
    this.then = (who) => joins(this.waiting(who, who));
  }

  /** Those who stood there before anybody looked. */
  before({ rush, wet, open }: Hour): Afoot[] {
    const { quiet, rush: full, rain, night } = MARKED.before;
    const many = !open ? night : wet ? rain : lerp(quiet, full, clamp(rush));
    return Array.from({ length: Math.round(many * (0.7 + 0.6 * this.rng())) }, (_, i) =>
      this.waiting(waitsAt(this.stand, i), this.somebody()),
    );
  }

  /** `waits`: how many are in line. */
  step(dt: number, { rush, wet, open }: Hour, waits: number, net: CrowdNet, view: View) {
    const { rng, stand, walkers, ways } = this;
    if (ways.length < MARKED.ways && this.tries < MARKED.tries) {
      this.tries++;
      const way = this.way(net);
      if (way) ways.push(way);
    }
    if ((this.next -= dt) > 0) return;
    const every = MARKED.every[stand.craft === 'jeepney' ? 'jeepney' : 'tricycle'],
      { quiet, rush: full, night } = MARKED.most;
    this.next = wet
      ? between(every.rain, rng())
      : lerp(between(every.quiet, rng()), between(every.rush, rng()), clamp(rush));
    // The last jeepney has left by then.
    const most = !open
      ? stand.craft === 'jeepney'
        ? 0
        : night
      : wet
        ? full
        : Math.round(lerp(quiet, full, clamp(rush)));
    const coming = walkers.all.reduce((sum, { then }) => sum + +(then === this.then), 0);
    const way = ways[Math.floor(rng() * ways.length)];
    if (!way || waits + coming >= most || view.shuts(way.trail)) return;
    sendAlong(walkers, way, this.somebody(), rng);
  }

  private somebody() {
    const { rng, label } = this,
      seed = Math.floor(rng() * 2 ** 31);
    const company = rng() < 0.2 ? family(seed).slice(0, 3) : alone(seed);
    return { company, seed, label, pace: between(MARKED.pace, rng()), rank: rng(), umbrella: rng() < 0.7 }; // prettier-ignore
  }
  private waiting(
    at: Point,
    who: Omit<Figure, keyof Point | 'hx' | 'hy' | 'walked' | 'scene'> & { pace: number },
  ) {
    // prettier-ignore
    const { company, seed, rank, umbrella, pace } = who;
    const one = onFoot(at, { company, seed, rank, umbrella, pace, label: this.label, scene: 'line' }); // prettier-ignore
    if ('hx' in at) Object.assign(one, { hx: at.hx, hy: (at as Figure).hy });
    return one;
  }

  /** A way there from somewhere near, on the side of the street where the line is. */
  private way(net: CrowdNet): Stream | undefined {
    const { rng, stand } = this,
      { link, side, head } = stand;
    const last = waitsAt(stand, 4),
      place = { link, at: clamp(head - 4, 0.5, link.length - 0.5) },
      goal: Goal = { ...last, kind: 'stand', radius: 0, place };
    const start =
      rng() < 0.6
        ? pickGoal(net.goals, stand.at, ['work', 'school', 'church', 'plaza'], rng())?.place
        : net.streets.nearest(
            { x: stand.at.x + (rng() - 0.5) * 320, y: stand.at.y + (rng() - 0.5) * 320 },
            60,
          );
    const legs = start && legsBetween(net, start, goal, false);
    // The way may come up the street or down it.
    const onto = legs?.at(-1)?.link === link ? side : side === 1 ? -1 : 1;
    const trail = trailTo(net, legs, rng(), onto);
    if (!trail) return;
    const [near, far] = MARKED.from,
      { length } = trail;
    const out = trail.doors.filter(({ at }) => at < length - near - 5 && at > length - far);
    if (!out.length) return;
    return {
      ...{ trail, scene: 'line', out, in: [{ ...last, at: length, main: false }] },
      ...{ most: Infinity, left: Infinity, wait: 0, then: this.then },
    };
  }
}
