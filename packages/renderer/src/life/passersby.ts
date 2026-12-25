/**
 * Whoever happens to come by where two vehicles have bumped (life/crash.ts): people of the city on
 * their way somewhere, who drive in from outside the view, wait in line there and go on. Once they
 * see how long the queue is, most of them go round by the side streets instead (life/detours.ts).
 */
import type { VehicleType } from '@atlas/shared';
import { DETOUR, type Detours, type Queue } from './detours';
import { hashString, sample } from './random';
import type { ServiceRun, ServiceStop, ServiceVehicles } from './service-vehicles';
import type { Mover, TileLife } from './simulate';
import { VEHICLES } from './vehicles';

export const PASSERSBY = {
  /** One comes along every so many s, but no more of them at a time than this, and so many at all. */
  every: [2.6, 5.2],
  most: 15,
  all: 60,
  /** So many of them come the way the two drove; and so many at most are on their way there each way. */
  own: 0.68,
  each: [8, 4],
  /** Until the police are there only so many, as they come that way. */
  before: 2,
  /** How fast they drive, m/s. */
  pace: [5.6, 8],
  /** They see the end of the queue from so far, m. */
  sees: 42,
  /** Where the way round it ends, m after it, how far that can be, and how often they look for one. */
  beyond: 45,
  round: 330,
  /** Whoever can't get on at a corner for so long, s, tries another way; and later on turns back. */
  stuck: { elsewhere: 14, back: 24 },
  tries: 5,
} as const;
/** What they drive: some more often than others. */
const CRAFTS: readonly VehicleType[] = [
  ...(['car', 'car', 'car', 'car', 'tricycle', 'tricycle', 'tricycle'] as const),
  ...(['motorcycle', 'motorcycle', 'jeepney'] as const),
];

/** A way past the place: where it is, which way it goes there, and where one comes out again. */
export type Passage = Pick<ServiceStop, 'at' | 'heading'> & { heading: readonly [number, number] };
type Service = Pick<
  ServiceVehicles,
  'send' | 'cancel' | 'wayLeft' | 'thinkAgain' | 'goesElsewhere' | 'beyond'
>;
type Passer = {
  run: ServiceRun;
  way: 0 | 1;
  /** What they made of the queue: nothing yet, to wait in it, or to go round. */
  about?: 'waits' | 'round' | undefined;
  /** It has no way round to where it goes, and goes elsewhere. */
  elsewhere?: true | undefined;
  /** How often it has found no other way at all. */
  tries: number;
  /** How long it has stood somewhere other than in the queue, s, and whether it has tried another way. */
  still: number;
  tried?: boolean;
};

export class Passersby {
  private passers: Passer[] = [];
  private count = 0;
  private next = 0;
  private time = 0;
  /** Nobody else is sent there. */
  private over = false;

  constructor(
    private readonly service: Service,
    /** The way the two drove, and the one against it. */
    private readonly passages: readonly [Passage, Passage],
    private readonly id: string,
    private readonly seed: number,
  ) {}

  /** Whether one of the vehicles there is one of them. */
  has({ service }: Mover): boolean {
    return !!service?.id.startsWith(`${this.id}/by/`);
  }

  /** Has more of them come along; `lead`: by now somebody leads the traffic past it. */
  comes(dt: number, lead = false) {
    this.time += dt;
    this.passers = this.passers.filter(({ run }) => !run.over);
    const { every, most, each, all, own, pace } = PASSERSBY,
      { count: k, seed, service, passers } = this;
    if (this.over || this.time < this.next || passers.length >= most || k >= all) return;
    const way = sample(seed, k, 72) < own ? 0 : 1,
      near = passers.filter((one) => one.way === way && !one.run.made && one.about !== 'round');
    this.count++;
    this.next = this.time + every[0] + (every[1] - every[0]) * sample(seed, k, 71);
    if (near.length >= (way && !lead ? PASSERSBY.before : each[way])) return;
    const { at, heading } = this.passages[way],
      craft = CRAFTS[Math.floor(sample(seed, k, 73) * CRAFTS.length)]!,
      { paints } = VEHICLES[craft];
    const there: ServiceStop = { at, heading, through: true, seconds: 0 };
    const passer: Passer = {
      ...{ way, tries: 0, still: 0 },
      run: service.send({
        ...{ id: `${this.id}/by/${k}`, craft, seed: hashString(`${this.id}/by/${k}`) },
        paint: paints[Math.floor(sample(seed, k, 74) * paints.length)]!,
        next: (run) => {
          if (run.made) return 'done';
          if (passer.about !== 'round') return there;
          return (!passer.elsewhere && this.beyond(way)) || 'done';
        },
      }),
    };
    passer.run.pace = pace[0] + (pace[1] - pace[0]) * sample(seed, k, 75);
    this.passers.push(passer);
  }
  private readonly ends: (ServiceStop | null | undefined)[] = [undefined, undefined];
  private beyond(way: 0 | 1): ServiceStop | undefined {
    const { at, heading } = this.passages[way];
    this.ends[way] ??= this.service.beyond(at, heading, PASSERSBY.beyond) ?? null;
    return this.ends[way] ?? undefined;
  }

  /** What they make of the queues, those along the way of the two first, `to` m from their start. */
  looks(detours: Detours, life: TileLife, to: readonly [number, number], dt: number) {
    for (const one of this.passers) {
      const { run, way } = one,
        { mover: m } = run,
        queue = detours.queues[way];
      if (m && run.life) this.getsOn(one, m, run.life, detours, life, dt);
      if (!m || !queue || run.made || one.about === 'round') continue;
      if (run.life === life && m.line === queue.line) {
        // Back to the corner, after it has turned round.
        if (m.dir !== queue.dir) this.goesRound(one, detours, life, queue);
        continue;
      }
      const left = this.service.wayLeft(run);
      if (left === undefined || left - (to[way] - queue.left) > PASSERSBY.sees) continue;
      const crossing = queue.left < DETOUR.full.within;
      if ((one.about && !crossing) || one.tries > PASSERSBY.tries) continue;
      if (detours.shuns(m, queue)) this.goesRound(one, detours, life, queue);
      else one.about = 'waits';
    }
  }
  /** Too many at once can lock a corner: then one of them gives way to the others. */
  private getsOn(
    one: Passer,
    m: Mover,
    own: TileLife,
    detours: Detours,
    life: TileLife,
    dt: number,
  ) {
    const { stuck } = PASSERSBY,
      waits = detours.queues.some(({ waiting }) => waiting.includes(m));
    if (waits || (m.v ?? 0) > 0.3 * own.perMeter) {
      one.still = 0;
      one.tried = false;
      return;
    }
    one.still += dt;
    if (one.still > stuck.elsewhere && !one.tried) {
      one.tried = true;
      if (this.service.goesElsewhere(one.run)) one.still = 0;
    }
    if (one.still > stuck.back && own === life && detours.sendBack(m)) one.still = 0;
  }
  private goesRound(one: Passer, detours: Detours, life: TileLife, { into }: Queue) {
    const was = one.about,
      { run } = one;
    one.about = 'round';
    run.shuns = (street) => street.life === life && into.has(street.code);
    for (const elsewhere of [undefined, true] as const) {
      one.elsewhere = elsewhere;
      if (this.service.thinkAgain(run, elsewhere ? undefined : PASSERSBY.round))
        return void detours.changed.push(run.mover!);
    }
    // It is too late for that at this corner, or there is no other street.
    one.tries++;
    one.about = was;
    delete one.elsewhere;
    delete run.shuns;
  }

  /** The street is about to be free: whoever isn't there yet has no trouble any more. */
  noMore() {
    this.over = true;
  }
  /** It is as if nothing had been there. */
  clear() {
    this.over = true;
    for (const { run } of this.passers) this.service.cancel(run.id);
    this.passers = [];
  }
}
