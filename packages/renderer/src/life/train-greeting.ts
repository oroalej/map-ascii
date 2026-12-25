/**
 * People who wave at trains (SPEC.md §4 "Trains"): those who live beside the track hear one coming,
 * hurry out of their doors to the open ground beside it, wave with both arms while it goes by, turn
 * with it, and go home. Now and then only, by day, at a place or two of those in view.
 */
import { tileToLngLat, type RuntimeWaving } from '@atlas/shared';
import { viewRect, type LifeViewContext } from './births';
import { homely } from './errands';
import { nearestOnSegment } from './folklore-geometry';
import { nearTracks } from './lifting';
import type { Point } from './occupancy';
import type { Call, Outing, OutingState, Outings } from './outings';
import { hashString, sample } from './random';
import type { LifeEnv, Mover } from './simulate';
import { trainIn, type RunningTrain, type TrackPlace } from './train-motion';
import { Paint } from './vehicles';

export const WAVING = {
  /** Zoomed out further than this there is nobody to be seen, and in more rain they stay in. */
  zoom: 17,
  rain: 0.4,
  /** They hear it once it is so near, s, and nobody comes out for one that is nearer than that. */
  hears: [8, 26],
  /** How often it is thought about, s, and how many places are tried for one train. */
  looks: 0.5,
  tries: 8,
  /** How many trains have anybody come out, once the first has had them, and in how many of the
   * squares of about 100 m along the track somebody feels like it, for each train. */
  often: 0.8,
  share: 0.75,
  /** How often there is a second place, and how far from the first, m. */
  second: 0.4,
  apart: 30,
  /** Places are so far from each other, m, so much of the view from its edges, and have a house so
   * near, m. */
  every: 10,
  inside: 0.12,
  house: 28,
  /** How many come, and how many of them are children. */
  people: [3, 6],
  children: 0.65,
  /** Where they stand, from the middle of the track, and no nearer to any; and how far apart, m. */
  stands: [5.4, 7],
  clear: 4.8,
  beside: 3.3,
  /** So much room they have there on every side, m. */
  turns: 0.4,
  /** They come out within so many s, but in time, so fast, m/s, a child faster, and go home. */
  within: 5,
  early: 4,
  hurry: [1.9, 2.4],
  child: 0.7,
  home: [0.9, 1.3],
  /**
   * They wave from when it is so near to the place, m, one after another, until its end has gone so
   * far from them.
   */
  waves: [34, 64],
  until: [14, 40],
  /** Then they lower their arms and look after it for so long, s. */
  after: [1.5, 5],
  /** Until it comes they look at each other now and then, for so long, s, and so often. */
  glances: { lasts: 1.8, share: 0.3 },
  /** Nobody waits any longer than so many s for it to come by. */
  patience: [50, 60],
} as const;
const SALT = 0x77617665;
/** Shirts that show from above, beside a gray track. */
const SHIRTS = [
  ...[Paint.red, Paint.yellow, Paint.orange, Paint.pink, Paint.sky, Paint.white],
] as const;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const spread = ([least, most]: readonly [number, number], share: number) =>
  least + (most - least) * share;

/** What they need of the world (life/simulate.ts `LifeWorld`). */
export type GreetingWorld = {
  readonly outings: Pick<Outings, 'send' | 'onward' | 'recall' | 'callOut' | 'room'>;
  readonly tracks: {
    trains(): RunningTrain[];
    ahead(train: RunningTrain): TrackPlace[];
    view(): LifeViewContext | undefined;
  };
};

/** A place beside the track, on the right of a train or on its left. */
type Beside = { track: TrackPlace; side: 1 | -1; at: Point };
/** Someone who comes out: when, s, and from how near on they wave until its end has gone how far, m. */
type Waver = {
  looks: Outing['looks'];
  seed: number;
  wait: number;
  from: number;
  until: number;
  patience: number;
  /** For how long they have waved, s. */
  waved: number;
  /** Follows the train, m in the tile: what `Outings` has them turn to. */
  eye: Point;
  go: () => OutingState;
  how?: OutingState;
};
type Spot = Beside & { people: Waver[]; spent: number };
/** A train, from when it is first heard. */
type Passing = {
  train: RunningTrain;
  seed: number;
  wait: number;
  tried: Beside[];
  asked?: { beside: Beside; call: Call } | undefined;
  spots: Spot[];
};

export class TrainGreeting {
  private readonly passings = new Map<Mover, Passing>();
  /** Nobody has come out yet: the first train that somebody watches doesn't go by without. */
  private first = true;

  constructor(
    private readonly config: RuntimeWaving,
    private readonly world: GreetingWorld,
  ) {}

  step(
    dt: number,
    { today, minutes, rain = 0 }: Pick<LifeEnv, 'today' | 'minutes' | 'rain'>,
    zoom = Infinity,
  ) {
    const { from, to } = this.config.hours;
    const open =
      today !== undefined &&
      minutes !== undefined &&
      minutes >= from * 60 &&
      minutes < to * 60 &&
      rain <= WAVING.rain &&
      zoom >= WAVING.zoom;
    if (!open) return this.clear();
    const trains = this.world.tracks.trains();
    for (const train of trains) {
      const { m, life } = train;
      let passing = this.passings.get(m);
      if (!passing) {
        const name = `${(m.speed / life.perMeter).toFixed(4)}/${m.paint}/${today}`;
        const seed = (hashString(name) ^ SALT) >>> 0;
        this.passings.set(m, (passing = { train, seed, wait: 0, tried: [], spots: [] }));
      }
      passing.train = train;
      this.look(passing, dt);
      for (const spot of passing.spots) this.greet(passing, spot, dt);
    }
    for (const [m, { spots }] of this.passings) {
      if (trains.some((train) => train.m === m)) continue;
      this.sendHome(spots);
      this.passings.delete(m);
    }
  }

  /** Looks for the next place to come out to, or hears who could. */
  private look(passing: Passing, dt: number) {
    const { asked, train, seed, spots, tried } = passing;
    if ((passing.wait -= dt) > 0) return;
    passing.wait = asked ? 0 : WAVING.looks;
    const speed = (train.m.v ?? train.m.speed) / train.life.perMeter;
    if (asked) {
      if (!asked.call.doors) return;
      passing.asked = undefined;
      const spot = this.settle(passing, asked.beside, asked.call, speed);
      if (spot) {
        spots.push(spot);
        this.first = false;
      }
      return;
    }
    const own = sample(seed, 0, 1);
    const most = own < WAVING.second ? 2 : +(this.first || own < WAVING.often);
    if (spots.length >= most || tried.length >= WAVING.tries || speed < 1) return;
    const beside = this.nextPlace(passing, speed);
    // They only hear it once it is near.
    if (!beside || beside.track.far > WAVING.hears[1] * speed) return;
    tried.push(beside);
    passing.asked = { beside, call: this.world.outings.callOut(beside.track.life, beside.at) };
  }

  /** The place beside the track nearest to the middle of the view, with a house by it, not tried yet. */
  private nextPlace({ train, seed, tried, spots }: Passing, speed: number): Beside | undefined {
    const { tracks } = this.world;
    const view = tracks.view();
    if (!view) return;
    let best: Beside | undefined,
      least = Infinity,
      next = WAVING.hears[0] * speed;
    const others = [...this.passings.values()].flatMap((one) => one.spots);
    for (const track of tracks.ahead(train)) {
      if (track.far < next) continue;
      next = track.far + WAVING.every;
      const { life, x, y, hx, hy } = track;
      const { x0, y0, x1, y1 } = viewRect(life, view, 0);
      const [dx, dy] = [x - (x0 + x1) / 2, y - (y0 + y1) / 2],
        off = Math.hypot(dx, dy);
      const inside = 0.5 - WAVING.inside;
      if (Math.abs(dx) > inside * (x1 - x0) || Math.abs(dy) > inside * (y1 - y0) || off >= least)
        continue;
      for (const side of [1, -1] as const) {
        const by = side * WAVING.stands[0];
        const at = { x: x - hy * by, y: y + hx * by };
        const near = (far: number) => (one: Beside) =>
          one.track.life === life && dist(one.at, at) < far;
        if ([...spots, ...others].some(near(WAVING.apart)) || tried.some(near(WAVING.every)))
          continue;
        if (!(this.first || this.feelsLikeIt(track, seed)) || !houseBy(track, at)) continue;
        best = { track, side, at };
        least = off;
        break;
      }
    }
    return best;
  }
  private feelsLikeIt({ life, x, y }: TrackPlace, seed: number) {
    const [lng, lat] = tileToLngLat(life.tile, { x: x * life.perMeter, y: y * life.perMeter });
    const square = hashString(`${lng.toFixed(3)}/${lat.toFixed(3)}`) >>> 0;
    return sample(square, seed, 2) < WAVING.share;
  }

  /** Who comes, and where each of them stands: side by side along the track. */
  private settle(
    { train, seed }: Passing,
    beside: Beside,
    { doors, leadsTo }: Call,
    speed: number,
  ): Spot | undefined {
    const { outings } = this.world,
      { track, side } = beside,
      { life, hx, hy } = track;
    if (!doors?.length || !leadsTo) return;
    // How long it still takes, from where the train is by now.
    const gone = dist(trainIn(train, life)[0]!, track);
    const left = gone / Math.max(1, speed);
    const name = `${seed}/${Math.round(track.x)}/${Math.round(track.y)}`,
      here = hashString(name) >>> 0;
    const own = (i: number, tag: number) => sample(here, i, tag);
    const wanted = Math.round(spread(WAVING.people, own(0, 3)));
    const people: Waver[] = [];
    for (let i = 0; i < WAVING.people[1] + 4 && people.length < wanted; i++) {
      // One in the middle, then to either side by turns.
      const along = ((i % 2 ? 1 : -1) * Math.ceil(i / 2) + 0.5 * (own(i, 4) - 0.5)) * WAVING.beside,
        out = side * spread(WAVING.stands, own(i, 5));
      const to = { x: track.x + hx * along - hy * out, y: track.y + hy * along + hx * out };
      // With room to turn round, which there isn't right by a wall.
      const roomy = [-WAVING.turns, WAVING.turns].every((x) =>
        [-WAVING.turns, WAVING.turns].every((y) => leadsTo({ x: to.x + x, y: to.y + y })),
      );
      if (!roomy || nearTracks(life, to, WAVING.clear)) continue;
      const door = doors[Math.floor((people.length * Math.min(3, doors.length)) / wanted)]!;
      const child = own(i, 6) < WAVING.children;
      const pace = spread(WAVING.hurry, own(i, 7)) + (child ? WAVING.child : 0);
      // Whoever would only see the end of it stays in.
      const spare = left - (door.way + Math.abs(along)) / pace;
      if (spare < 0) continue;
      const eye = { ...track };
      const stop = { to, facing: eye, pace, stay: Infinity };
      // No two alike side by side.
      const paint = SHIRTS[(Math.floor(own(0, 8) * SHIRTS.length) + i) % SHIRTS.length]!;
      const looks = [{ figure: child ? 'child' : 'adult', paint } as const];
      const person = hashString(`${name}/${i}`) >>> 0;
      people.push({
        ...{ eye, looks, seed: person },
        wait: Math.min(WAVING.within * own(i, 9), Math.max(0, spare - WAVING.early)),
        from: spread(WAVING.waves, (((i + here) % wanted) + own(i, 11)) / wanted),
        until: spread(WAVING.until, own(i, 10)),
        patience: spread(WAVING.patience, own(i, 12)),
        waved: 0,
        go: () =>
          outings.send({
            ...{ life, seed: person, from: door },
            ...{ pace: spread(WAVING.home, own(i, 13)), who: 'neighbor' },
            looks,
            stops: [
              ...[stop, { ...stop, pose: 'wave' } as const],
              { ...stop, stay: spread(WAVING.after, own(i, 14)) },
            ],
          }),
      });
    }
    return people.length >= WAVING.people[0] ? { ...beside, people, spent: 0 } : undefined;
  }

  /** They come out, wave, and look after it; whoever isn't there by the time it has gone turns back. */
  private greet({ train }: Passing, spot: Spot, dt: number) {
    const { outings } = this.world,
      { life } = spot.track;
    spot.spent += dt;
    const body = trainIn(train, life),
      near = nearest(body, spot.track).far;
    for (const [i, one] of spot.people.entries()) {
      const late = spot.spent > one.patience;
      if (!one.how) {
        if ((one.wait -= dt) <= 0 && !late) one.how = one.go();
        continue;
      }
      const { state, stop } = one.how;
      if (state !== 'going' && state !== 'there') continue;
      const { at, far, last } = nearest(body, one.how);
      const { lasts, share } = WAVING.glances;
      const glance = Math.floor(spot.spent / lasts + sample(one.seed, 0, 1));
      const beside = spot.people[(i + 1) % spot.people.length]!.how;
      const aside = !stop && beside?.out && sample(one.seed, glance, 2) < share;
      const { x, y } = aside ? beside : at;
      Object.assign(one.eye, { x, y });
      if (state === 'there' && stop === 1) one.waved += dt;
      // Nor do they wave on and on at one that has stopped.
      const gone = (last && far > one.until) || one.waved > one.patience / 3;
      if (late || (gone && !stop)) outings.recall(one.how);
      else if (state === 'there' && (stop ? stop === 1 && gone : near < one.from))
        outings.onward(one.how);
    }
  }

  /** By their looks, those who are out for a train, and whether it is still to come. */
  wavers(): Map<Outing['looks'], boolean> {
    const all = new Map<Outing['looks'], boolean>();
    for (const { train, spots } of this.passings.values())
      for (const { track, people } of spots) {
        const { far } = nearest(trainIn(train, track.life), track);
        for (const { how, looks, from } of people)
          if (how?.state === 'going' || how?.state === 'there')
            all.set(looks, how.stop === 0 && far >= from);
      }
    return all;
  }

  clear() {
    for (const { spots } of this.passings.values()) this.sendHome(spots);
    this.passings.clear();
  }
  private sendHome(spots: readonly Spot[]) {
    for (const { people } of spots)
      for (const { how } of people) if (how) this.world.outings.recall(how);
  }
}

/** The part of a train nearest to someone, how far off it is, m, and whether it is the end of it. */
function nearest(body: readonly Point[], to: Point) {
  let best = { at: body[0]!, far: dist(body[0]!, to), last: false };
  for (let i = 1; i < body.length; i++) {
    const { at, t } = nearestOnSegment(to, body[i - 1]!, body[i]!);
    const far = dist(at, to);
    if (far < best.far) best = { at, far, last: i === body.length - 1 && t === 1 };
  }
  return best;
}

/** Whether somebody lives near a place beside the track, on that side of it. */
function houseBy({ life, x, y }: TrackPlace, at: Point): boolean {
  const { geo, perMeter } = life;
  const over = ({ x: px, y: py }: Point) => (px - x) * (at.x - x) + (py - y) * (at.y - y) > 0;
  return (geo.areas ?? []).some(({ kind, rings: [ring], water, seating }) => {
    if (kind !== 'blocked' || water || seating || !ring || ring.length < 3) return false;
    const by = ring.some((p) => {
      const corner = { x: p.x / perMeter, y: p.y / perMeter };
      return dist(corner, at) < WAVING.house && over(corner);
    });
    return by && homely(ring, perMeter, Infinity);
  });
}
