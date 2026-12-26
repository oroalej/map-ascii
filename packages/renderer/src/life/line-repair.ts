/**
 * The crew that mends a power line after a storm (SPEC.md §4 "Storms"): a line truck comes, stops by
 * the pole, somebody goes up in its basket, and it leaves again. The main thread keeps the brownout
 * (power.ts) and sends for them (storm/cuts.ts); they tell it how far they are.
 */
import { localMetricProjection } from '@atlas/shared';
import { LIFE_ZOOM, PEOPLE } from './config';
import { walkFlap } from './people';
import { tileToLngLat } from '../raster/tile-space';
import type { LngLatBounds } from './procession';
import { drawSeedOf, hashString } from './random';
import type { ServiceRun, ServiceStop } from './service-vehicles';
import type { DepotWork, Lent } from './depot';
import type { LifeWorld, VisibleAgent } from './simulate';
import { Paint } from './vehicles';

/**
 * Sent with every step from the moment a line is down until the crew is `done` or `refused`; and
 * before that for each line that might come down, to `scout` whether they could get to it at all.
 */
export type RepairCall = {
  /** New for every one. */
  id: number;
  /** The pole that lost its line, and the middle of the street beside it, [lng, lat]. */
  at: readonly [number, number];
  street: readonly [number, number];
  scout?: true;
};
/** How far they are, with every frame while the call is sent. */
export type RepairReceipt = {
  id: number;
  /**
   * `refused`: nobody can come. `done`: the line is up again, and they pack up. `able`: there is a
   * way there, as long as nobody is in it. Nothing is said until that is known.
   */
  state: 'able' | 'coming' | 'working' | 'done' | 'refused';
};
/** A line truck's arm, as it is seen from above: where its basket is, [lng, lat], and whether they work on the line. */
export type Boom = { to: [number, number]; works: boolean };

/** What they do once the truck stands at the pole, s from then: one gets in the basket, the boom swings out, is there, is folded back, lies on the truck again, and off they go. */
export const SHIFT = {
  ...{ boards: 5.2, swings: 5.5, up: 8.7 },
  ...{ folds: 22.5, folded: 25.7, leaves: 31.2 },
} as const;
/**
 * The boom, m: how far ahead of the truck's middle it turns, and the light on the cab's roof is, how long it is folded back over its tail,
 * how far it reaches at most, and how short of the pole the basket stays. The truck stops about so
 * far `before` the pole, and no nearer to it than `least`, or it would hide under its own boom.
 */
export const BOOM = {
  /** How high up its foot is, on the truck, and its basket, m. */
  high: [2.9, 7.5],
  ...{ turns: 1, lamp: 1.6, folded: 3.9, reach: 14, short: 0.8 },
  ...{ before: 7, least: 4.5 },
} as const;
/**
 * Who gets out at the cab's door, m ahead of the truck's middle and to its right, and where they go,
 * each a moment `after` the truck stopped, s: one to near the pole, where they stay below, and one to
 * the basket at its tail. Each puts out a cone there (drawings/boom.ts), and takes it in again.
 */
const CREW = {
  door: [2.2, 1.7],
  pace: 1.5,
  posts: [
    { at: [5, 2.3], after: 0.5 },
    { at: [-3.7, 1.7], after: 1.1 },
  ],
} as const;
const wayTo = ({ at }: Post) => Math.hypot(at[0] - CREW.door[0], at[1] - CREW.door[1]);
type Post = (typeof CREW.posts)[number];

/** How far out the boom is, 0-1, so many seconds after the truck stopped. */
function outAt(standing: number) {
  const { swings, up, folds, folded } = SHIFT;
  const t = Math.min((standing - swings) / (up - swings), (folded - standing) / (folded - folds));
  const share = Math.min(1, Math.max(0, t));
  return share * share * (3 - 2 * share);
}

/**
 * Where the truck stops: best with the pole to its right and a little ahead, and nowhere from where
 * the boom doesn't get to it.
 */
function stopFor({ at, street }: RepairCall): Omit<ServiceStop, 'seconds'> {
  const { to, from } = localMetricProjection(at);
  const [x, y] = to(street);
  const back = BOOM.before / Math.max(1e-6, Math.hypot(x, y));
  return {
    at: from([-y * back, x * back]),
    off: { of: at, from: BOOM.least, to: BOOM.reach - BOOM.turns },
  };
}
const orderFor = (call: RepairCall) => {
  const id = `line/${call.id}`;
  const next = (): ServiceStop => ({ ...stopFor(call), seconds: Infinity });
  return {
    id,
    craft: 'linetruck',
    paint: Paint.white,
    seed: hashString(id),
    next,
    soon: true,
  } as const;
};
/** Places on and round the truck, m ahead of its middle and to its right. */
function aboutTruck({ lng, lat, ahead, side }: VisibleAgent) {
  const { to, from } = localMetricProjection([lng, lat]);
  const [front, right] = [to(ahead!), to(side!)];
  return {
    at: (along: number, across: number) =>
      from([front[0] * along + right[0] * across, front[1] * along + right[1] * across]),
    of: (place: readonly [number, number]): [along: number, across: number] => {
      const [x, y] = to(place);
      return [x * front[0] + y * front[1], x * right[0] + y * right[1]];
    },
  };
}
/** Where the basket is when the boom is `out` so far toward the pole: it comes round from the tail. */
function basketAt(truck: VisibleAgent, pole: readonly [number, number], out: number) {
  const { at, of } = aboutTruck(truck);
  const [along, across] = of(pole);
  const way = Math.atan2(across, along - BOOM.turns);
  const back = across < 0 ? -Math.PI : Math.PI;
  const far = Math.min(BOOM.reach, Math.hypot(along - BOOM.turns, across) - BOOM.short);
  const angle = back + (way - back) * out;
  const length = BOOM.folded + (Math.max(BOOM.short, far) - BOOM.folded) * out;
  return at(BOOM.turns + Math.cos(angle) * length, Math.sin(angle) * length);
}

type Job = {
  call: RepairCall;
  /** The truck's, and where it is once it is on the streets. */
  id: string;
  lent: Lent;
  /** The yard that it came from. */
  yard: DepotWork | undefined;
  /** The line is up; and the truck may go. */
  done: boolean;
  released: boolean;
};

export class LineRepair {
  receipt: RepairReceipt | undefined;
  private job: Job | undefined;
  /** The line that they were last asked about, and who looks for a way there, if it has a curb at all. */
  private scouted: { call: RepairCall; run: ServiceRun | undefined } | undefined;

  constructor(private readonly world: LifeWorld) {}

  /** Who is called just now, if anyone. */
  answer(call: RepairCall | undefined) {
    this.receipt = undefined;
    const { job } = this;
    // Whoever has mended it still packs up by themselves.
    if (job && job.call.id !== call?.id && (call || !job.done || job.released)) this.drop(job);
    if (!call) return;
    if (call.scout) {
      if (this.scouted?.call.id !== call.id) this.scouted = { call, run: this.scout(call) };
      const { run } = this.scouted;
      if (!run || run.over)
        this.receipt = { id: call.id, state: run?.over === 'done' ? 'able' : 'refused' };
      return;
    }
    this.job ??= this.send(call);
    this.receipt = { id: call.id, state: stateOf(this.job) };
  }
  private drop({ id, yard, done, released }: Job) {
    if (!done) {
      if (yard) yard.recalls(id);
      else this.world.service.cancel(id);
    } else if (!released) this.world.service.release(id);
    this.job = undefined;
  }
  private scout(call: RepairCall): ServiceRun | undefined {
    const { service } = this.world;
    if (!service.couldStop(stopFor(call), 'linetruck')) return;
    return service.send({ ...orderFor(call), scout: true });
  }
  private send(call: RepairCall): Job {
    const order = orderFor(call);
    const { service, depots } = this.world,
      yard = depots.find(({ depot }) => depot.serves === 'power');
    const job: Omit<Job, 'lent'> = { call, id: order.id, yard, done: false, released: false };
    const next = () => (job.done ? 'done' : order.next());
    const lent = yard?.lends({ id: job.id, next }) ?? { run: service.send({ ...order, next }) };
    return Object.assign(job, { lent });
  }

  step() {
    const { job } = this;
    const standing = job?.lent.run?.standing;
    if (!job || standing === undefined) return;
    if (standing >= SHIFT.folded) job.done = true;
    if (job.released || standing < SHIFT.leaves) return;
    this.world.service.release(job.id);
    job.released = true;
  }

  /** The boom on the truck that is at it, and whoever is on foot. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    const { job } = this;
    if (!job || job.released) return;
    const { life, mover, standing = -Infinity } = job.lent.run ?? {};
    if (!life || !mover) return;
    // Another one may still be on its way home.
    const { to } = localMetricProjection(tileToLngLat(life.tile, mover));
    const truck = admitted.find(
      ({ vehicle, lng, lat }) => vehicle === 'linetruck' && Math.hypot(...to([lng, lat])) < 5,
    );
    if (!truck?.ahead || !truck.side) return;
    const { pace, posts } = CREW;
    truck.cones = posts.map(
      (post) => standing >= post.after + wayTo(post) / pace && standing < SHIFT.folded + post.after,
    );
    if (standing < 0) return;
    const aboard = standing >= SHIFT.boards && standing < SHIFT.folded;
    if (aboard)
      truck.boom = {
        to: basketAt(truck, job.call.at, outAt(standing)),
        works: standing >= SHIFT.up + 0.6 && standing < SHIFT.folds - 0.6,
      };
    if (zoom < LIFE_ZOOM.person.min) return;
    for (const post of aboard ? [posts[0]] : posts) {
      const worker = onFoot(truck, job, standing, post);
      if (worker && admitted.length < maxAgents && (!bounds || within(bounds, worker)))
        admitted.push(worker);
    }
  }
  clear() {
    if (this.job) this.drop(this.job);
    this.receipt = this.scouted = undefined;
  }
}

const within = ([west, south, east, north]: LngLatBounds, { lng, lat }: VisibleAgent) =>
  lng >= west && lng <= east && lat >= south && lat <= north;
function stateOf({ done, lent: { run } }: Job): RepairReceipt['state'] {
  if (done) return 'done';
  if (run?.over) return 'refused';
  return run?.standing === undefined ? 'coming' : 'working';
}

/** One of them on their way from the cab, at their post, or on their way back. */
function onFoot(
  truck: VisibleAgent,
  { id }: Job,
  standing: number,
  post: Post,
): VisibleAgent | undefined {
  const { door, pace, posts } = CREW;
  const way = wayTo(post);
  const [came, goes] = [standing - post.after, standing - SHIFT.folded - post.after];
  const walked = Math.min(way, came * pace) - Math.max(0, goes) * pace;
  if (walked <= 0) return undefined;
  const { at, of } = aboutTruck(truck);
  const [along, across] = [(post.at[0] - door[0]) / way, (post.at[1] - door[1]) / way];
  const [x, y] = [door[0] + along * walked, door[1] + across * walked];
  const [lng, lat] = at(x, y);
  const there = walked === way;
  const flap = there ? 0 : walkFlap(walked, PEOPLE.stride);
  let facing = Math.atan2(across, along);
  if (goes > 0) facing += Math.PI;
  else if (there) {
    // They turn to the basket, wherever it is, and away from it as they are about to go.
    const [bx, by] = truck.boom ? of(truck.boom.to) : [BOOM.turns - BOOM.folded, 0];
    const turn = Math.atan2(by - y, bx - x) - facing;
    const round = Math.atan2(Math.sin(turn), Math.cos(turn));
    const left = Math.max(0, goes / post.after + 1);
    facing += left ? round + (Math.sign(round || 1) * Math.PI - round) * left : round * Math.min(1, 2 * (came - way / pace)); // prettier-ignore
  }
  return {
    kind: 'person',
    lng,
    lat,
    ahead: at(x + Math.cos(facing), y + Math.sin(facing)),
    fieldLabel: 'Line worker (simulated)',
    flap,
    people: [{ figure: 'adult', kind: 'crew', paint: Paint.orange, lateral: 0, back: 0, flap }],
    drawSeed: drawSeedOf(hashString(id), posts.indexOf(post)),
  };
}
