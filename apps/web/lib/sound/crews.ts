import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN } from './mix';
import { onSteel } from './sites';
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
  compactor: { first: [8, 15], every: [25, 45], apart: 10 },
  // Bags and cartons slide out of it.
  bagThud: { first: [1.5, 3], every: [2.2, 4.5], apart: 1.6 },
  // Earth and stones that slide out of a bed.
  scatter: { first: [0.4, 1], every: [1.4, 2.6], apart: 1.2 },
  // Two beeps, a second apart, and on like that for as long as it backs up.
  reverseBeep: { first: [0, 0], every: [1.9, 1.9], apart: 1.8 },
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
/** So long after a collector began to swing a bag, s, it lands in the truck (`TOSS`,
 * drawings/works.ts). */
const LANDS = 1.2;
/** And after a neighbor began to swing a bucket the water is out of it (`WORK.bucket`). */
const SPLASHES = 0.75;
/** Who beeps as it backs up. */
const BEEPS: ReadonlySet<string | undefined> = new Set(['garbagetruck', 'dumptruck', 'grader', 'linetruck', 'container', 'truck']); // prettier-ignore
/** Whose engine is heard as it starts, and what it does with what it has on it. */
const MACHINES: ReadonlySet<string | undefined> = new Set(['excavator', 'dumptruck', 'grader', 'linetruck', 'container', 'truck', 'forklift']); // prettier-ignore
/** Gravel and soil that fall into a truck or out of it, and an engine as large as that: deeper than what lies about, or a car. */
const FALLS = 0.72;
const LARGE = 0.8;
/** Chains round a reel of wire are lighter than the tracks of a bulldozer. */
const REEL = 1.15;
/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;
/** Whoever wasn't looked at for this long, s, may have done anything since. */
const STALE = 1;

/** Where it was, when, s, and how fast it went, m/s, once that is known. */
type Truck = { lng: number; lat: number; at: number; speed: number | undefined };

type Machine = { starts: boolean; hauls: SoundingAgent['hauls']; full: boolean };

/**
 * Those at work on the streets: the garbage truck and its crew, those who mend the road, and those
 * who build a house, the machines in the yards of the roads department and the power company, and the
 * forklifts of a loading yard. And the children who cheer at a train, the neighbors at a fire, and
 * whoever backs up a bus or truck.
 */
export class Crews {
  private looked = -Infinity;
  private trucks = new Map<number, Truck>();
  /** Whose bag has landed. */
  private threw = new Set<number>();
  /** What each machine did, and had on it, at the last look. */
  private machines = new Map<number, Machine>();
  /** When each of them is heard next, by what they do and who they are, s. */
  private due = new Map<string, number>();
  private last = new Map<Job, number>();
  private rang = -Infinity;
  private rings = -Infinity;

  /** What is heard of them at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    if (now - this.looked > STALE) {
      this.trucks.clear();
      this.threw.clear();
      this.machines.clear();
      this.due.clear();
    }
    this.looked = now;
    const out: Cry[] = [];
    const trucks: typeof this.trucks = new Map();
    const threw: typeof this.threw = new Set();
    const due: typeof this.due = new Map();
    const machines: typeof this.machines = new Map();

    const hear = (agent: SoundingAgent, name: ShotName, rate: number, who?: number) => {
      const from = hearFrom(s, agent);
      const close = closeness(from, carryOf(name));
      const gain = SHOT_GAIN[name] * nearness(s.zoom) * fade(close);
      if (gain < FAINT) return false;
      // The rattle of a jackhammer is the first thing that distance takes away.
      const near = name === 'jackhammer' ? fade(close) : close;
      const level = { gain, pan: 0.7 * from.pan, near };
      out.push({ name, rate, level, ...(who !== undefined && { who }) });
      return true;
    };
    const goesOn = (agent: SoundingAgent, id: number, job: Job) => {
      const { first, every, apart } = JOBS[job];
      const key = `${job}/${id}`;
      let at = this.due.get(key) ?? now + within(first);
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
      if (agent.backing || (agent.backs && BEEPS.has(agent.vehicle)))
        goesOn(agent, id, 'reverseBeep');
      // The tracks and the blade of a bulldozer, now and then.
      if (agent.vehicle === 'bulldozer' && !agent.parked) goesOn(agent, id, 'clank');
      if (MACHINES.has(agent.vehicle)) {
        // prettier-ignore
        const { starts, hauls, arm } = agent,
          is: Machine = { starts: !!starts, hauls, full: !!arm?.full },
          was = this.machines.get(id);
        machines.set(id, is);
        const varied = 0.94 + 0.12 * Math.random();
        if (is.starts && !was?.starts) hear(agent, 'restart', LARGE * varied);
        // A bucket that empties, and a truck that brings gravel or gets soil; branches drag over its edge.
        // The chains of a crane as a reel of wire comes up, and as it is set down.
        if (agent.vehicle === 'linetruck') {
          if (arm && was && was.full !== is.full) hear(agent, 'clank', REEL * varied);
        } else if (was?.full && !is.full) hear(agent, 'gravel', FALLS * varied);
        // The forks under a pallet as they lift it, and as they set it down.
        const lifts = agent.vehicle === 'forklift';
        if (was && !arm && was.hauls !== hauls)
          if (lifts) hear(agent, 'bedClank', 1.25 * varied);
          else if (hauls === 'branches') hear(agent, 'limbDrag', varied);
          else if (hauls === 'soil' || (was.hauls === 'gravel' && !hauls)) hear(agent, 'gravel', 0.8 * FALLS * varied); // prettier-ignore
      }
      if (agent.tips) goesOn(agent, id, agent.vehicle === 'dumptruck' ? 'scatter' : 'bagThud');
      if (agent.work === 'drill') goesOn(agent, id, 'jackhammer');
      if (agent.work === 'dig') goesOn(agent, id, 'shovel');
      if (agent.work === 'hammer')
        goesOn(agent, id, onSteel(agent, s.agents) ? 'clank' : 'hammering');
      const falls = agent.work === 'load' ? LANDS : agent.work === 'bucket' ? SPLASHES : Infinity;
      if ((agent.worked ?? 0) >= falls) {
        threw.add(id);
        if (!this.threw.has(id))
          if (agent.work === 'load') hear(agent, 'bagThud', 0.93 + 0.14 * Math.random());
          else hear(agent, 'splash', 0.8 + 0.25 * Math.random());
      }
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
      // On a landfill it has nobody to call.
      const rings =
        agent.tips === undefined &&
        (goes(last?.speed) && !goes(speed)
          ? now - this.rang > again
          : goes(speed) && speed! < slow && now > this.rings);
      // A bell is cast to its note, and each truck has its own.
      if (rings && hear(agent, 'truckBell', 0.95 + 0.1 * ((id * 0.618) % 1), id)) {
        this.rang = now;
        this.rings = now + within(every);
      }
      if (agent.loading) goesOn(agent, id, 'compactor');
    }
    this.trucks = trucks;
    this.machines = machines;
    this.threw = threw;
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
