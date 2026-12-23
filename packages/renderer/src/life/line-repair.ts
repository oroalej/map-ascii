/**
 * The crew that mends a power line after a storm (SPEC.md §4 "Storms"): a line truck comes, stops by
 * the pole, somebody goes up in its basket, and it leaves again. The main thread keeps the brownout
 * (power.ts) and sends for them (storm/cuts.ts); they tell it how far they are.
 */
import { localMetricProjection } from '@atlas/shared';
import { LIFE_ZOOM, PEOPLE } from './config';
import { walkFlap } from './people';
import type { LngLatBounds } from './procession';
import { drawSeedOf, hashString } from './random';
import type { ServiceOrder, ServiceRun } from './service-vehicles';
import type { LifeWorld, VisibleAgent } from './simulate';
import { Paint } from './vehicles';

/** Sent with every step from the moment a line is down until the crew is `done` or `refused`. */
export type RepairCall = {
  /** New for every one. */
  id: number;
  /** The pole that lost its line, and the middle of the street beside it, [lng, lat]. */
  at: readonly [number, number];
  street: readonly [number, number];
};
/** How far they are, with every frame while the call is sent. */
export type RepairReceipt = {
  id: number;
  /** `refused`: nobody can come. `done`: the line is up again, and they pack up. */
  state: 'coming' | 'working' | 'done' | 'refused';
};
/** A line truck's arm, as it is seen from above: where its basket is, [lng, lat], and whether they work on the line. */
export type Boom = { to: [number, number]; works: boolean };

/** Who drives the city's trucks (life/service-vehicles.ts). */
type Fleet = {
  /** It is a live object: how it goes is read off it at every step. */
  send(order: ServiceOrder): Pick<ServiceRun, 'standing' | 'over'>;
  release(id: string): void;
  cancel(id: string): void;
};

/** What they do once the truck stands at the pole, s from then: the boom swings out, is there, is folded back, lies on the truck again, and off they go. */
export const SHIFT = { swings: 1.2, up: 4.4, folds: 18.4, folded: 21.6, leaves: 24.5 } as const;
/**
 * The boom, m: how far ahead of the truck's middle it turns, how long it is folded back over its tail,
 * how far it reaches at most, and how short of the pole the basket stays. The truck stops so far
 * `before` the pole, or it would hide under its own boom.
 */
export const BOOM = { turns: 1, folded: 3.9, reach: 14, short: 0.8, before: 7 } as const;
/** The one who stays below, m ahead of the truck's middle and to its right: from the cab's door to near the pole. */
const BELOW = { door: [2.2, 1.7], stands: [5, 2.3], pace: 1.1 } as const;

/** How far out the boom is, 0-1, so many seconds after the truck stopped. */
function outAt(standing: number) {
  const { swings, up, folds, folded } = SHIFT;
  const t = Math.min((standing - swings) / (up - swings), (folded - standing) / (folded - folds));
  const share = Math.min(1, Math.max(0, t));
  return share * share * (3 - 2 * share);
}

/** Where the truck is to stop: with the pole to its right, and a little ahead. */
function stopFor({ at, street }: RepairCall): [number, number] {
  const { to, from } = localMetricProjection(at);
  const [x, y] = to(street);
  const back = BOOM.before / Math.max(1e-6, Math.hypot(x, y));
  return from([-y * back, x * back]);
}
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
  /** The truck's. */
  id: string;
  run: Pick<ServiceRun, 'standing' | 'over'>;
  /** The line is up; and the truck may go. */
  done: boolean;
  released: boolean;
};

export class LineRepair {
  receipt: RepairReceipt | undefined;
  private job: Job | undefined;

  constructor(private readonly world: LifeWorld) {}

  private get service() {
    return (this.world as LifeWorld & { service?: Fleet }).service;
  }

  /** Who is called just now, if anyone. */
  answer(call: RepairCall | undefined) {
    this.receipt = undefined;
    const { job } = this;
    // Whoever has mended it still packs up by themselves.
    if (job && job.call.id !== call?.id && (call || !job.done || job.released)) this.drop(job);
    if (!call) return;
    this.job ??= this.send(call);
    this.receipt = { id: call.id, state: this.job ? stateOf(this.job) : 'refused' };
  }
  private drop({ id, done, released }: Job) {
    if (!done) this.service?.cancel(id);
    else if (!released) this.service?.release(id);
    this.job = undefined;
  }
  private send(call: RepairCall): Job | undefined {
    const { service } = this;
    if (!service) return undefined;
    const id = `line/${call.id}`;
    const job: Omit<Job, 'run'> = { call, id, done: false, released: false };
    const run = service.send({
      id,
      craft: 'linetruck',
      paint: Paint.white,
      seed: hashString(id),
      next: () => (job.done ? 'done' : { at: stopFor(call), seconds: Infinity }),
    });
    return Object.assign(job, { run });
  }

  step() {
    const { job } = this;
    if (job?.run.standing === undefined) return;
    if (job.run.standing >= SHIFT.folded) job.done = true;
    if (job.released || job.run.standing < SHIFT.leaves) return;
    this.service?.release(job.id);
    job.released = true;
  }

  /** The boom on the truck that is at it, and whoever stays below. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    const { job } = this;
    const standing = job?.run.standing;
    if (!job || standing === undefined || job.released) return;
    const truck = admitted.find(({ vehicle }) => vehicle === 'linetruck');
    if (!truck?.ahead || !truck.side) return;
    const out = outAt(standing);
    if (out > 0)
      truck.boom = {
        to: basketAt(truck, job.call.at, out),
        works: standing >= SHIFT.up + 0.6 && standing < SHIFT.folds - 0.6,
      };
    if (zoom < LIFE_ZOOM.person.min || admitted.length >= maxAgents) return;
    const helper = below(truck, job, standing);
    if (helper && (!bounds || within(bounds, helper))) admitted.push(helper);
  }
  clear() {
    if (this.job) this.drop(this.job);
    this.receipt = undefined;
  }
}

const within = ([west, south, east, north]: LngLatBounds, { lng, lat }: VisibleAgent) =>
  lng >= west && lng <= east && lat >= south && lat <= north;
function stateOf({ done, run }: Job): RepairReceipt['state'] {
  if (done) return 'done';
  if (run.over) return 'refused';
  return run.standing === undefined ? 'coming' : 'working';
}

/** The one who stays below, on their way from the cab, looking up, or on their way back. */
function below(truck: VisibleAgent, { id }: Job, standing: number): VisibleAgent | undefined {
  const { door, stands, pace } = BELOW;
  const way = Math.hypot(stands[0] - door[0], stands[1] - door[1]);
  const gone = Math.max(0, standing - SHIFT.folded) * pace;
  const walked = Math.min(way, standing * pace) - gone;
  if (walked <= 0) return undefined;
  const { at, of } = aboutTruck(truck);
  const [along, across] = [(stands[0] - door[0]) / way, (stands[1] - door[1]) / way];
  const [x, y] = [door[0] + along * walked, door[1] + across * walked];
  const [lng, lat] = at(x, y);
  const there = walked === way;
  const flap = there ? 0 : walkFlap(walked, PEOPLE.stride);
  let [fx, fy]: readonly [number, number] = gone ? [-along, -across] : [along, across];
  if (there && truck.boom) {
    // They keep an eye on the basket.
    const [bx, by] = of(truck.boom.to);
    const far = Math.max(1e-6, Math.hypot(bx - x, by - y));
    [fx, fy] = [(bx - x) / far, (by - y) / far];
  }
  return {
    kind: 'person',
    lng,
    lat,
    ahead: at(x + fx, y + fy),
    flap,
    people: [{ figure: 'adult', kind: 'crew', paint: Paint.orange, lateral: 0, back: 0, flap }],
    drawSeed: drawSeedOf(hashString(id), 0),
  };
}
