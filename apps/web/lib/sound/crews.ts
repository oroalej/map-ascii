import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN } from './mix';
import { stageBy } from './sites';
import type { ShotName } from './synth';
import { closeness, fade, hearFrom, metersBetween, nearness } from './view';
import { type Cry, within } from './wild';

type Span = readonly [from: number, to: number];
/**
 * What is heard again and again while someone is at it: the first time so long after they are first
 * seen to be, s, and then so long after the last. After one, another crew's or digger's waits for at
 * least `apart`, so that however many there are, they don't add up, nor work in step.
 */
const JOBS = {
  jackhammer: { first: [0.5, 5], every: [8, 16], apart: 6 },
  shovel: { first: [0.5, 4], every: [4, 9], apart: 1.8 },
  hammering: { first: [0.5, 6], every: [7, 15], apart: 4 },
  clank: { first: [1, 8], every: [10, 22], apart: 7 },
  bagThud: { first: [1, 3], every: [2.5, 7], apart: 0.8 },
  compactor: { first: [8, 15], every: [25, 45], apart: 10 },
  kids: { first: [0, 2], every: [4, 8], apart: 2.5 },
} as const satisfies Partial<Record<ShotName, { first: Span; every: Span; apart: number }>>;
type Job = keyof typeof JOBS;
/** Whoever's turn it isn't tries again this much after the other, s. */
const TURN: Span = [0.2, 1.6];

/**
 * A garbage truck rings while it rolls slower than `slow` m/s, so often, s, and once it has stopped
 * (below `still`), if it hasn't rung for `again` s.
 */
const BELL = { still: 0.5, slow: 5.5, every: [15, 28], again: 10 } as const;
/** Nobody drives faster than this, m/s: it was put there. */
const FASTEST = 25;
/** A bag that was let go of this close to a truck, m, has gone into it. */
const THROW_M = 14;
/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;
/** Whoever wasn't looked at for this long, s, may have done anything since. */
const STALE = 1;

/** Where it was, when, s, and how fast it went, m/s, once that is known. */
type Truck = { lng: number; lat: number; at: number; speed: number | undefined };

/**
 * Those at work on the streets: the garbage truck and its crew, those who mend the road, and those
 * who build a house. And the children who cheer at a train, and the neighbors at a fire.
 */
export class Crews {
  private looked = -Infinity;
  private trucks = new Map<number, Truck>();
  /** Who has a bag. */
  private laden = new Set<number>();
  /** Whose sign lets the traffic go. */
  private waving = new Set<number>();
  /** Who is throwing a bucket of water at a fire. */
  private throwing = new Set<number>();
  /** When each of them is heard next, by what they do and who they are, s. */
  private due = new Map<string, number>();
  private last = new Map<Job, number>();
  private rang = -Infinity;
  private rings = -Infinity;

  /** What is heard of them at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    if (now - this.looked > STALE) {
      this.trucks.clear();
      this.laden.clear();
      this.waving.clear();
      this.throwing.clear();
      this.due.clear();
    }
    this.looked = now;
    const out: Cry[] = [];
    const trucks: typeof this.trucks = new Map();
    const laden: typeof this.laden = new Set();
    const waving: typeof this.waving = new Set();
    const throwing: typeof this.throwing = new Set();
    const due: typeof this.due = new Map();
    const thrown: SoundingAgent[] = [];

    const hear = (agent: SoundingAgent, name: ShotName, rate: number) => {
      const from = hearFrom(s, agent);
      const close = closeness(from, carryOf(name));
      const gain = SHOT_GAIN[name] * nearness(s.zoom) * fade(close);
      if (gain < FAINT) return false;
      // The rattle of a jackhammer is the first thing that distance takes away.
      const near = name === 'jackhammer' ? fade(close) : close;
      const level = { gain, pan: 0.7 * from.pan, near };
      out.push({ name, rate, level });
      return true;
    };
    const goesOn = (agent: SoundingAgent, id: number, job: Job, atOnce = false) => {
      const { first, every, apart } = JOBS[job];
      const key = `${job}/${id}`;
      let at = atOnce ? now : (this.due.get(key) ?? now + within(first));
      if (now >= at) {
        const free = (this.last.get(job) ?? -Infinity) + apart;
        if (now < free) at = free + within(TURN);
        else {
          if (hear(agent, job, 0.93 + 0.14 * Math.random())) this.last.set(job, now);
          at = now + within(every);
        }
      }
      due.set(key, at);
    };

    for (const agent of s.agents) {
      const id = agent.inspectionId ?? agent.drawSeed;
      if (id === undefined || agent.prop) continue;
      if (agent.bag) laden.add(id);
      else if (this.laden.has(id)) thrown.push(agent);
      if (agent.work === 'drill') goesOn(agent, id, 'jackhammer');
      if (agent.work === 'dig') goesOn(agent, id, 'shovel');
      if (agent.work === 'hammer')
        goesOn(agent, id, stageBy(agent, s.agents) === 'steel' ? 'clank' : 'hammering');
      if (agent.work === 'bucket') {
        if (!this.throwing.has(id)) hear(agent, 'splash', 0.8 + 0.25 * Math.random());
        throwing.add(id);
      }
      if (agent.work === 'go') waving.add(id);
      // As a sign turns to stop. The traffic takes turns seldom enough (narrows.ts) for each of them.
      if (agent.work === 'stop' && this.waving.has(id)) hear(agent, 'flagWhistle', 1);
      if (agent.people?.some(({ pose, figure }) => pose === 'wave' && figure === 'child'))
        goesOn(agent, id, 'kids');
    }
    for (const agent of s.agents) {
      const id = agent.inspectionId;
      if (agent.vehicle !== 'garbagetruck' || agent.parked || id === undefined) continue;
      const last = this.trucks.get(id);
      const speed = last && speedOf(last, agent, now);
      trucks.set(id, { lng: agent.lng, lat: agent.lat, at: now, speed });
      const { still, slow, again, every } = BELL;
      const goes = (at = 0) => at > still;
      const rings =
        goes(last?.speed) && !goes(speed)
          ? now - this.rang > again
          : goes(speed) && speed! < slow && now > this.rings;
      // A bell is cast to its note, and each truck has its own.
      if (rings && hear(agent, 'truckBell', 0.95 + 0.1 * ((id * 0.618) % 1))) {
        this.rang = now;
        this.rings = now + within(every);
      }
      if (!agent.loading) continue;
      const lands = thrown.some((who) => metersBetween(who, agent) < THROW_M);
      goesOn(agent, id, 'bagThud', lands);
      goesOn(agent, id, 'compactor');
    }
    this.trucks = trucks;
    this.laden = laden;
    this.waving = waving;
    this.throwing = throwing;
    this.due = due;
    return out;
  }
}

/** How fast it goes, m/s, evened out over the last few looks. */
function speedOf(last: Truck, agent: SoundingAgent, now: number) {
  const since = now - last.at;
  if (since <= 0) return last.speed;
  const speed = metersBetween(last, agent) / since;
  const drove = speed < FASTEST ? speed : 0;
  return last.speed === undefined ? drove : (last.speed + drove) / 2;
}
