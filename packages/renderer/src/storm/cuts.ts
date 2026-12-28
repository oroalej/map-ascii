/**
 * The lines a storm brings down (SPEC.md §4 "Storms"): sparks fly at a pole, and the neighborhood
 * round it goes dark (power.ts). A crew is sent for (life/line-repair.ts), and once they have mended
 * it the light comes back: it is a line they can get to, if there is one. Which line it is and when is
 * hashed, never drawn at random.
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
import { areaAround } from '../power/area';
import { HOLDS_MS } from '../power/generators';
import { ARC_LIGHT } from '../power/mark';
import { allLitAfter, orderAt, type Outage } from '../power/outage';
import { between } from '../touch/ink';
import type { Touch } from '../touch/touches';
import { bubbleOver } from './bubble';
import { generatorsIn, holdBack } from './generators';
import { CHEERED } from './cheers';
import { ARCS, bang, burstOf } from './sparks';
import { nearestOn, stretches } from './street';
import { fallen, WIRE } from './wire';

type LngLat = readonly [number, number];

/** Seconds are Life's own: they stand still while nobody watches. */
export const CUTS = {
  /** From this zoom on, where the dark is a patch in a city full of lights. */
  zoom: 16,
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
  /** And for one that a visitor's lightning struck. */
  struck: [3, 5],
  alone: [12, 20],
  most: 200,
  /** Whoever is at it by then has so much more time. */
  finish: 40,
  /** Out of view for so long, it is as if nothing had been. */
  away: 40,
  /** When it is looked for who has a generator (storm/generators.ts). */
  sought: 3,
  /** How often it crackles while they work on it. */
  crackles: [2.5, 5],
  /**
   * What would flash too often together. Its arcs are out while the lamp of their truck turns so near
   * to it, m, also where the wire lies toward it; and none begins so soon before the light is back or
   * a generator beside it starts, s: that is as long as a burst lights up places and a second more.
   */
  arrives: 49,
  hushes: 1.6,
  /** The sign over it comes once the bang is over, shows for so long, and again so long after that, until they are there. */
  sign: { first: 1.4, shows: 4.5, again: [10, 15] },
  /** How long after they stopped there the crew shows how hard it is, and after the light is back how pleased they are, from and until, s. */
  crew: { works: [12, 15.5], pleased: [0.8, 4] },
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
  /** It is watched, and not in flight. */
  open: boolean;
  /** Whether a storm blows; and else the shower that passes, and the city's moment, s. */
  storm: boolean;
  shower?: Shower;
  moment: number;
  /** Whether lightning lights the map now, or just has, or is about to: nothing else flashes then. */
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
/** The lines there are to choose from, the one a crew is asked about, and the one it is to be, with the streets there and what goes dark. */
type Plan = {
  lines: Line[];
  any?: Line;
  asked?: { line: Line; id: number; since: number };
  falls?: { line: Line; tiles: ReturnType<Grid['streets']>; block: Outage['block'] };
};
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
  /** The crew's bubble while they work has been up. */
  sighs?: true;
};

/** Where a generator's light and that of the arcs may fall on one place, m from the pole, wherever the wire's end is. */
const BESIDE = ARC_LIGHT.reach + WIRE.length[1] + 9;
/** More than `CUTS.reach`, in degrees of latitude. */
const NEAR = CUTS.reach / 100_000;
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
    // From far out there are thousands of both.
    if (Math.abs(at[1] - lamp.base[1]) > NEAR) continue;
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
  /** No lightning that strikes before then is to be seen: the light comes back to one block after another, and they cheer, ms. */
  calm = -Infinity;
  /** Nor before then one that a visitor calls down, for all the light of the arcs, which nobody could hold back for it. */
  arcs = -Infinity;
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
  /** Life's clock at the last step: it stands still while nobody watches. */
  private clock = -Infinity;

  constructor(private readonly grid: Grid) {}

  /**
   * A visitor had lightning strike the pole at `at` (atlas/strikes.ts): its wire comes down there and
   * then, and a crew comes as for any. Whether it did: not while another line is down, or the light away.
   */
  strike(at: LngLat, { time, now }: Pick<StormScene, 'time' | 'now'>): boolean {
    const { power, streets } = this.grid;
    if (this.fault || !power.whole) return false;
    const tiles = streets();
    const { from } = localMetricProjection(at);
    const near = stretches(at, CUTS.reach, tiles)
      .map((street) => nearestOn(street, [0, 0]))
      .sort((a, b) => a.away - b.away)[0];
    if (!near) return false;
    const street = from([near.at[0], -near.at[1]]);
    const wire = fallen(at, street, this.count, tiles);
    if (!power.strike(at, tiles, now, { at, wire })) return false;
    this.begin(at, street, wire, time, now, CUTS.struck);
    return true;
  }

  /** On to this moment. Whether the lights are other ones now. */
  step(scene: StormScene): boolean {
    const { version } = this.grid.power;
    if (this.fault) this.follow(this.fault, scene);
    else if (this.due(scene)) this.scout(scene);
    else this.call = this.plan = undefined;
    this.clock = scene.time;
    return this.grid.power.version !== version;
  }

  private chance(tag: number) {
    return sample(this.grid.seed, this.count, tag);
  }

  private due({ time, camera, bounds, open, storm, shower, moment }: StormScene): boolean {
    if (!open || camera.zoom < CUTS.zoom || !(storm || shower)) {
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
    const { time, receipt, bounds, bright } = scene;
    const plan = (this.plan ??= { lines: this.linesIn(bounds) });
    const { asked, lines, falls } = plan;
    if (falls) {
      if (!bright) this.bringDown(falls, scene);
      return;
    }
    if (asked) {
      const state = receipt?.id === asked.id ? receipt.state : undefined;
      if (!state && time - asked.since < CUTS.asks) return;
      if (state !== 'refused') return this.ready(plan, asked.line);
    }
    const line = lines.shift();
    if (line) {
      plan.any ??= line;
      const { at, street } = line;
      const call = { id: --this.asks, at, street, scout: true } as const;
      plan.asked = { line, id: call.id, since: time };
      this.call = call;
    } else if (plan.any) this.ready(plan, plan.any);
    else {
      this.call = this.plan = undefined;
      this.notBefore = time + CUTS.again;
    }
  }

  /** Works out what goes dark a step before it does: that takes a moment, and would hold up the bang. */
  private ready(plan: Plan, line: Line) {
    const { base, roadCenter } = line.lamp;
    const tiles = this.grid.streets();
    this.call = undefined;
    plan.falls = { line, tiles, block: areaAround({ at: base, center: roadCenter }, tiles) };
  }

  private bringDown(
    { line, tiles, block }: NonNullable<Plan['falls']>,
    { time, now, moment }: StormScene,
  ) {
    const { at, street, lamp } = line;
    this.spent = Math.floor(moment / SHOWERS.slot);
    const wire = fallen(at, street, this.count, tiles);
    this.grid.power.cut(lamp, tiles, now, false, { at, wire }, block);
    this.begin(at, street, wire, time, now, CUTS.sends);
  }
  /** The power is out for that: the bang, and all that follows. */
  private begin(
    at: LngLat,
    street: LngLat,
    wire: ReturnType<typeof fallen>,
    time: number,
    now: number,
    sends: readonly [number, number],
  ) {
    const { power, stir, report } = this.grid;
    this.call = this.plan = undefined;
    const { id } = power.outage!;
    this.fault = {
      id,
      call: { id, at, street },
      since: time,
      seen: time,
      sends: time + between(sends, this.chance(3)),
      crackled: 0,
      bursts: now + between(ARCS.first, this.chance(4)),
      signs: time + CUTS.sign.first,
    };
    this.count++;
    stir(bang(at, id, wire));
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

  private follow(fault: Fault, scene: StormScene) {
    const { time, now, lively, bounds, camera, receipt, bright } = scene;
    const { power, report, stir } = this.grid;
    const { outage } = power;
    // It was ended with the hour, the season or the year.
    if (outage?.id !== fault.id) return this.rest(time);
    // Whoever looks round in the dark is still there.
    const amid = orderAt(outage.block, [camera.lng, camera.lat]) > 0;
    if (amid || within(bounds, fault.call.at)) fault.seen = time;
    if (!lively || time - fault.seen > CUTS.away) {
      power.end();
      return this.rest(time);
    }
    const crew = receipt?.id === fault.id ? receipt.state : undefined;
    if (crew === 'refused') fault.alone ??= time + between(CUTS.alone, this.chance(6));
    const latest = fault.since + CUTS.most + (crew === 'working' ? CUTS.finish : 0);
    const ends = Math.min(fault.alone ?? Infinity, latest);
    if (bright) holdBack(outage, now);
    if (crew === 'done' || time >= ends) {
      if (bright) return;
      power.tend(false);
      this.calm = now + allLitAfter(outage) + 1000 * CHEERED;
      // Nor does its sign stay; those who have mended it are pleased.
      stir(crew === 'done' ? bubbleOver(fault.call.at, 'thumbs', CUTS.crew.pleased, 'sign') : { at: fault.call.at, seconds: 0, layer: 'over', key: 'sign' }); // prettier-ignore
      if (power.repaired(now, false)) report(false);
      return this.rest(time);
    }
    this.call = time >= fault.sends && fault.alone === undefined ? fault.call : undefined;
    // Their light waits for the last burst too.
    const works = crew === 'working';
    if (works && !fault.sighs) {
      fault.sighs = true;
      stir(bubbleOver(fault.call.at, 'working', CUTS.crew.works, 'sign'));
    }
    power.tend(works && (!!outage.fault!.tended || now >= fault.bursts));
    // Looking for the buildings takes a moment, so it waits until all is dark.
    if (!outage.generators && time >= fault.since + CUTS.sought)
      power.supply(generatorsIn(outage, this.grid.streets()));
    if (outage.fault!.tended) this.crackle(fault, time);
    // On a map that stands still nothing leaps.
    else if (!works && time > this.clock)
      this.spark(fault, outage, scene, time < ends - CUTS.hushes);
  }

  /** While they are at it the sparks are theirs (drawings/agents.ts), and only heard from here. */
  private crackle(fault: Fault, time: number) {
    const heard = fault.crackles !== undefined && time >= fault.crackles;
    if (heard) this.grid.crackled(fault.call.at, 0.8);
    if (heard || fault.crackles === undefined)
      fault.crackles = time + between(CUTS.crackles, sample(fault.id, ++fault.crackled, 7));
  }

  /** And until then arcs leap there again and again if they `may`, with a sign over it now and then. */
  private spark(fault: Fault, outage: Outage, { time, now, bright }: StormScene, may: boolean) {
    const { stir, crackled } = this.grid;
    const { id, call } = fault;
    const { at } = call;
    const { shows, again } = CUTS.sign;
    const { to } = localMetricProjection(at);
    const { beacon, generators } = outage;
    if (beacon && Math.hypot(...to(beacon.at)) < CUTS.arrives) return;
    if (time >= fault.signs) {
      fault.signs = time + shows + between(again, sample(id, Math.floor(time), 9));
      stir({ at, seconds: shows, layer: 'over', key: 'sign', bubble: { mood: 'zap', from: 0, to: shows, up: 3, sign: true } }); // prettier-ignore
    }
    if (now < fault.bursts || bright || !may) return;
    const falters = generators?.some(({ starts, glow }) => {
      const ms = now - outage.since - starts;
      return (
        ms > -1000 * CUTS.hushes &&
        ms < HOLDS_MS + 1000 &&
        glow.some((place) => Math.hypot(...to(place)) < BESIDE)
      );
    });
    if (falters) return;
    const { burst, next, calm, loud } = burstOf(outage.fault!, id, now);
    outage.fault!.burst = burst;
    fault.bursts = next;
    this.arcs = calm;
    crackled(at, loud);
  }

  /** It is over: nothing more happens for a while. */
  private rest(time: number) {
    this.call = this.plan = this.fault = undefined;
    this.over = undefined;
    this.notBefore = time + between(CUTS.next, this.chance(8));
  }
}
