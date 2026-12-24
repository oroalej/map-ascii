/**
 * The lines a storm brings down (SPEC.md §4 "Storms"): sparks fly at a pole, and its block goes dark
 * (power.ts). A crew is sent for (life/line-repair.ts), and once they have mended it the light comes
 * back: it is a line they can get to, if there is one. Which line it is and when is hashed, never drawn at random.
 */
import { localMetricProjection, type UtilityPole, type UtilityRecord } from '@atlas/shared';
import { sample } from '../life/exhaust';
import type { StreetFixture } from '../life/fixtures';
import { LampState, placeSeed } from '../life/lights';
import type { RepairCall, RepairReceipt } from '../life/line-repair';
import type { LngLatBounds } from '../life/procession';
import { SHOWERS, type Shower } from '../life/showers';
import type { LampFixture, Power } from '../power';
import type { LifeTile } from '../life/simulate';
import { blockAround } from '../power/block';
import { orderAt } from '../power/outage';
import { between } from '../touch/ink';
import type { Touch } from '../touch/touches';
import { generatorsIn } from './generators';
import { ARCS, bang, burstOf } from './sparks';
import { fallen } from './wire';

type LngLat = readonly [number, number];

/** Seconds are Life's own: they stand still while nobody watches. */
export const CUTS = {
  /** How long the storm blows over a view before it brings down the first line there. */
  first: [25, 45],
  /** How long nothing more happens once the light is back. */
  next: [180, 300],
  /** A live shower does it only if it is this hard, 0-1, and only so many of those; by its first gust. */
  shower: { hard: 0.75, share: 0.25, after: 10 },
  /** The view has to be at rest for so long, or nobody would see where it happened. */
  still: 3,
  /** Where there is no line to bring down it looks again later. */
  again: 15,
  /** When the crew is sent for; how soon the light is back if nobody can come; and at the latest. */
  sends: [8, 15],
  alone: [12, 20],
  most: 170,
  /** Whoever is at it by then has so much more time. */
  finish: 40,
  /** Out of view for so long, it is as if nothing had been. */
  away: 40,
  /** When it is looked for who has a generator (storm/generators.ts). */
  sought: 1.5,
  /** How often it crackles while they work on it. */
  crackles: [2.5, 5],
  /** Its arcs are out while the lamp of their truck turns so near to it, m: together they would flash too often. */
  arrives: 34,
  /** The sign over it shows for so long, and again so long after that, until they are there. */
  sign: { shows: 4.5, again: [10, 15] },
  /** How much of the view at each edge is left out, as there may be a menu over it; and if there is nothing within that. */
  edges: [0.32, 0.18],
  /** How far from its lamp a pole may be, and how far beside the middle of its street, m. */
  reach: 22,
  beside: [1.5, 14],
  /** How many lines it looks at, near the middle and farther out, and how long a crew has to say
   * whether they could get to one, s. */
  tries: 8,
  asks: 3,
} as const;

/** What the map is like now, for whatever the storm may do. */
export type StormScene = {
  /** Life's clock, s; and `performance.now()`, ms. */
  time: number;
  now: number;
  camera: { lng: number; lat: number; zoom: number };
  bounds: LngLatBounds;
  /** Life goes on, in today's city. */
  lively: boolean;
  /** It is watched, from near enough, and not in flight. */
  open: boolean;
  /** Whether a storm blows; and else the shower that passes, and the city's moment, s. */
  storm: boolean;
  shower?: Shower;
  moment: number;
  /** Whether lightning lights the map now, or just has, or is about to. */
  bright?: boolean;
  receipt?: RepairReceipt;
};
/** What it needs of the map. */
export type Grid = {
  power: Power;
  seed: number;
  fixtures: () => readonly StreetFixture[];
  /** The tiles with poles, where the city draws them. */
  poles: () => readonly { utilities?: readonly UtilityRecord[] }[];
  /** The streets of the whole window. */
  streets: () => readonly Pick<LifeTile, 'tile' | 'life'>[];
  stir: (touch: Touch) => void;
  /** The power went out or came back, for whoever listens; and arcs were to be heard, so `loud`, 0-1. */
  report: (on: boolean) => void;
  crackled: (at: LngLat, loud: number) => void;
};

/** A line that may come down: its lamp, its pole or that lamp, and the middle of the street beside it. */
type Line = { lamp: LampFixture; at: LngLat; street: LngLat; rank: number };
/** The lines there are to choose from, and the one a crew is asked about. */
type Plan = { lines: Line[]; any?: Line; asked?: { line: Line; id: number; since: number } };
type Fault = {
  /** The brownout's. */
  id: number;
  call: RepairCall;
  /** When it came down, and when it was last in view. */
  since: number;
  seen: number;
  sends: number;
  /** When the light comes back by itself, once nobody can come. */
  alone?: number;
  /** When it is next to be heard while they work on it, and how many times it was. */
  crackles?: number;
  crackled: number;
  /** When its arcs leap next, ms, and when there is next a sign over it. */
  bursts: number;
  signs: number;
};

const within = ([west, south, east, north]: LngLatBounds, [lng, lat]: LngLat) =>
  lng >= west && lng <= east && lat >= south && lat <= north;
function inner([west, south, east, north]: LngLatBounds, edge: number): LngLatBounds {
  const [x, y] = [edge * (east - west), edge * (north - south)];
  return [west + x, south + y, east - x, north - y];
}

/** The line at a lamp: from the best pole near it, or where there is none the lamp's own. */
function lineAt(lamp: LampFixture, poles: readonly UtilityPole[]): Line {
  const { to, from } = localMetricProjection(lamp.base);
  const middle = to(lamp.roadCenter);
  let [best, nearest]: [Line, number] = [
    { lamp, at: lamp.base, street: lamp.roadCenter, rank: 0 },
    Infinity,
  ];
  for (const { at, normal, transformer } of poles) {
    const [x, y] = to(at);
    const away = Math.hypot(x, y);
    const rank = transformer ? 2 : 1;
    if (away > CUTS.reach || rank < best.rank || (rank === best.rank && away >= nearest)) continue;
    // How far it stands beside the lamp's own street; at a corner it may be on the other one.
    const off = (x - middle[0]) * normal[0] + (y - middle[1]) * normal[1];
    if (Math.abs(off) < CUTS.beside[0] || Math.abs(off) > CUTS.beside[1]) continue;
    best = { lamp, at, street: from([x - off * normal[0], y - off * normal[1]]), rank };
    nearest = away;
  }
  return best;
}

export class Cuts {
  /** What the simulation is to be asked for, if anything. */
  call: RepairCall | undefined;
  private plan: Plan | undefined;
  private asks = 0;
  private fault: Fault | undefined;
  private count = 0;
  /** From where on the storm has blown over which view, and since when that is at rest. */
  private over: { camera: StormScene['camera']; since: number } | undefined;
  private last: StormScene['camera'] | undefined;
  private rests = 0;
  private notBefore = -Infinity;
  /** The shower that has done its worst already. */
  private spent: number | undefined;

  constructor(private readonly grid: Grid) {}

  /** On to this moment. Whether the lights are other ones now. */
  step(scene: StormScene): boolean {
    const { version } = this.grid.power;
    if (this.fault) this.follow(this.fault, scene);
    else if (this.due(scene)) this.scout(scene);
    else this.call = this.plan = undefined;
    return this.grid.power.version !== version;
  }

  private chance(tag: number) {
    return sample(this.grid.seed, this.count, tag);
  }

  private due({ time, camera, bounds, open, storm, shower, moment }: StormScene): boolean {
    if (!open || !(storm || shower)) {
      this.over = undefined;
      return false;
    }
    const { last } = this;
    if (last?.lng !== camera.lng || last.lat !== camera.lat || last.zoom !== camera.zoom)
      this.rests = time;
    this.last = camera;
    const was = this.over?.camera;
    const elsewhere =
      !was ||
      Math.abs(was.lng - camera.lng) > (bounds[2] - bounds[0]) / 2 ||
      Math.abs(was.lat - camera.lat) > (bounds[3] - bounds[1]) / 2 ||
      Math.abs(was.zoom - camera.zoom) > 1;
    if (elsewhere) this.over = { camera, since: time };
    const blows = time - this.over!.since;
    if (time < this.notBefore || time - this.rests < CUTS.still || !this.grid.power.whole)
      return false;
    if (storm) return blows >= between(CUTS.first, this.chance(1));
    const slot = Math.floor(moment / SHOWERS.slot);
    const { hard, share, after } = CUTS.shower;
    return (
      shower!.rain >= hard &&
      shower!.front > 0 &&
      blows >= after &&
      slot !== this.spent &&
      sample(this.grid.seed, slot, 2) < share
    );
  }

  /** Asks a crew about one line after the other, and brings down the first they could get to. */
  private scout(scene: StormScene) {
    const { time, receipt, bounds } = scene;
    const plan = (this.plan ??= { lines: this.linesIn(bounds) });
    const { asked, lines } = plan;
    if (asked) {
      const state = receipt?.id === asked.id ? receipt.state : undefined;
      if (!state && time - asked.since < CUTS.asks) return;
      if (state !== 'refused') return this.bringDown(asked.line, scene);
    }
    let line = lines.shift();
    while (line && !this.spares(line)) line = lines.shift();
    if (line) {
      plan.any ??= line;
      const { at, street } = line;
      const call = { id: --this.asks, at, street, scout: true } as const;
      plan.asked = { line, id: call.id, since: time };
      this.call = call;
    } else if (plan.any) this.bringDown(plan.any, scene);
    else {
      this.call = this.plan = undefined;
      this.notBefore = time + CUTS.again;
    }
  }

  private bringDown({ at, street, lamp }: Line, { time, now, moment }: StormScene) {
    const { power, streets, stir, report } = this.grid;
    this.call = this.plan = undefined;
    this.spent = Math.floor(moment / SHOWERS.slot);
    const tiles = streets();
    power.cut(lamp, tiles, now, false, { at, wire: fallen(at, street, this.count, tiles) });
    const { id } = power.outage!;
    this.fault = {
      id,
      call: { id, at, street },
      since: time,
      seen: time,
      sends: time + between(CUTS.sends, this.chance(3)),
      crackled: 0,
      bursts: now + between(ARCS.first, this.chance(4)),
      signs: time,
    };
    this.count++;
    stir(bang(at, id));
    report(true);
  }

  /** The lines to the streetlights that are well in view, the best first. */
  private linesIn(bounds: LngLatBounds): Line[] {
    const { power, fixtures, poles } = this.grid;
    const [near, further] = CUTS.edges.map((edge) => inner(bounds, edge)) as [
      LngLatBounds,
      LngLatBounds,
    ];
    const lamps = fixtures().filter(
      (fixture): fixture is LampFixture =>
        fixture.kind === 'streetlight' &&
        fixture.state !== LampState.dead &&
        within(further, fixture.base) &&
        power.mayCut(fixture),
    );
    if (!lamps.length) return [];
    const stand = poles().flatMap(({ utilities = [] }) =>
      utilities.flatMap((record) =>
        record.kind === 'pole' && !record.pole.partner ? [record.pole] : [],
      ),
    );
    const dice = ({ lamp: { base } }: Line) =>
      sample(placeSeed(base[0] * 1e5, base[1] * 1e5), this.count, 5);
    const lines = lamps
      .map((lamp) => lineAt(lamp, stand))
      .sort((a, b) => b.rank - a.rank || dice(a) - dice(b));
    return [true, false].flatMap((middle) =>
      lines.filter(({ lamp }) => within(near, lamp.base) === middle).slice(0, CUTS.tries),
    );
  }
  /** Whether no traffic light goes out with a line. */
  private spares({ lamp }: Line) {
    const { fixtures, streets } = this.grid;
    const block = blockAround({ at: lamp.base, center: lamp.roadCenter }, streets());
    return fixtures().every(
      (fixture) =>
        (fixture.kind !== 'signal' && fixture.kind !== 'pedestrian-signal') ||
        orderAt(block, fixture.base) === 0,
    );
  }

  private follow(fault: Fault, scene: StormScene) {
    const { time, now, lively, bounds, receipt } = scene;
    const { power, report } = this.grid;
    const { outage } = power;
    // It was ended with the hour, the season or the year.
    if (outage?.id !== fault.id) return this.rest(time);
    if (within(bounds, fault.call.at)) fault.seen = time;
    if (!lively || time - fault.seen > CUTS.away) {
      power.end();
      return this.rest(time);
    }
    const crew = receipt?.id === fault.id ? receipt.state : undefined;
    if (crew === 'refused') fault.alone ??= time + between(CUTS.alone, this.chance(6));
    const latest = fault.since + CUTS.most + (crew === 'working' ? CUTS.finish : 0);
    if (crew === 'done' || time >= Math.min(fault.alone ?? Infinity, latest)) {
      power.tend(false);
      if (power.repaired(now, false)) report(false);
      return this.rest(time);
    }
    this.call = time >= fault.sends && fault.alone === undefined ? fault.call : undefined;
    power.tend(crew === 'working');
    // Looking for the buildings takes a moment, so it waits until the dark has set in.
    if (!outage.generators && time >= fault.since + CUTS.sought)
      power.supply(generatorsIn(outage, this.grid.streets()));
    if (crew === 'working') this.crackle(fault, time);
    else this.spark(fault, scene);
  }

  /** While they are at it the sparks are theirs (drawings/agents.ts), and only heard from here. */
  private crackle(fault: Fault, time: number) {
    const heard = fault.crackles !== undefined && time >= fault.crackles;
    if (heard) this.grid.crackled(fault.call.at, 0.8);
    if (heard || fault.crackles === undefined)
      fault.crackles = time + between(CUTS.crackles, sample(fault.id, ++fault.crackled, 7));
  }

  /** And until then arcs leap there again and again, with a sign over it now and then. */
  private spark(fault: Fault, { time, now, bright }: StormScene) {
    const { power, stir, crackled } = this.grid;
    const { id, call } = fault;
    const { at } = call;
    const { shows, again } = CUTS.sign;
    if (time >= fault.signs) {
      fault.signs = time + shows + between(again, sample(id, Math.floor(time), 9));
      stir({ at, seconds: shows, layer: 'over', key: 'sign', bubble: { mood: 'zap', from: 0, to: shows, up: 3, sign: true } }); // prettier-ignore
    }
    const { beacon } = power.outage!;
    const arrives = beacon && Math.hypot(...localMetricProjection(at).to(beacon.at)) < CUTS.arrives;
    if (now < fault.bursts || bright || arrives) return;
    const { burst, next, loud } = burstOf(power.outage!.fault!, id, now);
    power.outage!.fault!.burst = burst;
    fault.bursts = next;
    crackled(at, loud);
  }

  /** It is over: nothing more happens for a while. */
  private rest(time: number) {
    this.call = this.plan = this.fault = undefined;
    this.over = undefined;
    this.notBefore = time + between(CUTS.next, this.chance(8));
  }
}
