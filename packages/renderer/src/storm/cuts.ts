/**
 * The lines a storm brings down (SPEC.md §4 "Storms"): sparks fly at a pole, and its block goes dark
 * (power.ts). A crew is sent for (life/line-repair.ts), and once they have mended it the light comes
 * back. Which line it is and when is hashed, never drawn at random.
 */
import { localMetricProjection, type UtilityPole, type UtilityRecord } from '@atlas/shared';
import { sample } from '../life/exhaust';
import type { StreetFixture } from '../life/fixtures';
import { LampState, placeSeed } from '../life/lights';
import type { RepairCall, RepairReceipt } from '../life/line-repair';
import type { LngLatBounds } from '../life/procession';
import { SHOWERS, type Shower } from '../life/showers';
import type { LampFixture, Power } from '../power';
import { blockAround, type StreetTile } from '../power/block';
import { orderAt } from '../power/outage';
import { between } from '../touch/ink';
import type { Touch } from '../touch/touches';
import { bang, spit } from './sparks';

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
  /** How often the line spits sparks, and how often it crackles while they work on it. */
  spits: [5, 11],
  crackles: [2.5, 5],
  /** How much of the view at each edge is left out, as there may be a menu over it; and if there is nothing within that. */
  edges: [0.32, 0.18],
  /** How far from its lamp a pole may be, and how far beside the middle of its street, m. */
  reach: 22,
  beside: [1.5, 14],
  /** How many lines it tries for one whose block has no traffic light. */
  tries: 8,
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
  streets: () => readonly StreetTile[];
  stir: (touch: Touch) => void;
  /** The power went out or came back, for whoever listens; and a spark was to be heard. */
  report: (on: boolean) => void;
  crackled: (at: LngLat) => void;
};

/** A line that may come down: its lamp, its pole or that lamp, and the middle of the street beside it. */
type Line = { lamp: LampFixture; at: LngLat; street: LngLat; rank: number };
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
  /** When it is next to be heard, and how many times it was. */
  sparks: number;
  spat: number;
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
    else if (this.due(scene)) this.bringDown(scene);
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

  private bringDown(scene: StormScene) {
    const { time, now, moment, bounds } = scene;
    const { power, streets, stir, report } = this.grid;
    const tiles = streets();
    const [near, further] = CUTS.edges;
    const line =
      this.choose(inner(bounds, near), tiles) ?? this.choose(inner(bounds, further), tiles);
    if (!line) {
      this.notBefore = time + CUTS.again;
      return;
    }
    const { at, street, lamp } = line;
    this.spent = Math.floor(moment / SHOWERS.slot);
    power.cut(lamp, tiles, now, false, { at });
    const { id } = power.outage!;
    this.fault = {
      id,
      call: { id, at, street },
      since: time,
      seen: time,
      sends: time + between(CUTS.sends, this.chance(3)),
      sparks: time + between(CUTS.spits, this.chance(4)),
      spat: 0,
    };
    this.count++;
    stir(bang(at, id));
    report(true);
  }

  /** A streetlight well in view and the line to it, in a block without a traffic light. */
  private choose(view: LngLatBounds, tiles: readonly StreetTile[]): Line | undefined {
    const { power, fixtures, poles } = this.grid;
    const lamps: LampFixture[] = [];
    const signals: LngLat[] = [];
    for (const fixture of fixtures())
      if (fixture.kind === 'signal' || fixture.kind === 'pedestrian-signal')
        signals.push(fixture.base);
      else if (
        fixture.kind === 'streetlight' &&
        fixture.state !== LampState.dead &&
        within(view, fixture.base) &&
        power.mayCut(fixture)
      )
        lamps.push(fixture);
    if (!lamps.length) return undefined;
    const near = poles().flatMap(({ utilities = [] }) =>
      utilities.flatMap((record) =>
        record.kind === 'pole' && !record.pole.partner ? [record.pole] : [],
      ),
    );
    const dice = ({ lamp: { base } }: Line) =>
      sample(placeSeed(base[0] * 1e5, base[1] * 1e5), this.count, 5);
    return lamps
      .map((lamp) => lineAt(lamp, near))
      .sort((a, b) => b.rank - a.rank || dice(a) - dice(b))
      .slice(0, CUTS.tries)
      .find(({ lamp }) => {
        const block = blockAround({ at: lamp.base, center: lamp.roadCenter }, tiles);
        return signals.every((at) => orderAt(block, at) === 0);
      });
  }

  private follow(fault: Fault, { time, now, lively, bounds, receipt }: StormScene) {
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
    this.spark(fault, time, crew === 'working');
  }

  /** While they are at it the sparks are theirs (drawings/agents.ts), and only heard from here. */
  private spark(fault: Fault, time: number, working: boolean) {
    const { stir, crackled } = this.grid;
    const { crackles, spits } = CUTS;
    if (working) fault.sparks = Math.min(fault.sparks, time + crackles[1]);
    if (time < fault.sparks) return;
    const { id, call } = fault;
    const dice = sample(id, ++fault.spat, 7);
    fault.sparks = time + between(working ? crackles : spits, dice);
    if (!working) stir(spit(call.at, id * 64 + fault.spat));
    crackled(call.at);
  }

  /** It is over: nothing more happens for a while. */
  private rest(time: number) {
    this.call = this.fault = undefined;
    this.over = undefined;
    this.notBefore = time + between(CUTS.next, this.chance(8));
  }
}
