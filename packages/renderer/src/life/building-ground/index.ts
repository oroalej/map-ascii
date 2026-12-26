/**
 * Work on ground that was cleared to build on (SPEC.md §4 "Building grounds"): excavators dig and load
 * the trucks, these haul it to the other end, a bulldozer spreads it there, and buildings rise floor by
 * floor as on the smaller sites (life/construction.ts). Nobody of them is on a street. Only in today's
 * city, and only near the view.
 */
import { bandVisibility, localMetricProjection, type BuildingGround, type DialogueWork, type EmojiMood, type GroundBuilding } from '@atlas/shared'; // prettier-ignore
import type { Spot } from '../../fields/land';
import { plus } from '../../fields/way';
import { insideOf } from '../../grounds/sheet';
import { EXTENT, lngLatToTile, metersPerUnit } from '../../raster/tile-space';
import { LIFE_ZOOM } from '../config';
import { FLOOD, WADE } from '../flood';
import { BUILDING, buildingAt, Site, type BuildingProgress } from '../construction';
import type { CrashWorld } from '../crash';
import type { GroundTalk, GroundWork } from '../ground-work';
import type { LngLatBounds } from '../procession';
import { drawSeedOf, hashString, sample } from '../random';
import type { LifeEnv, TileLife, VisibleAgent } from '../simulate';
import { LEAP } from '../street-works';
import type { TapReply } from '../tap';
import { Paint } from '../vehicles';
import { Hauler, DUMPS } from './hauler';
import { Lanes, LANES } from './lanes';
import { Pusher, type Heap } from './pusher';
import { Shovel, type Drop } from './shovel';

export const CLEARED = {
  /** Nobody works while it is so far out of view, m, and all of it is over after so long, s. */
  near: 60,
  gone: 12,
  /** What a building takes behind it and before it, and on either side, m, as the smaller sites have it. */
  lot: { behind: 2.7, before: 5.8, aside: 3 },
  /** From how hard a rain on nobody works, 0-1. */
  rain: BUILDING.rain,
  /** A bubble shows for so long, s, and one says or shows something as often as this, 0-1. */
  bubble: 2.8,
  says: 0.5,
  /** From how wet the ground is on a driver has something to say about the mud, and up to where about the dust. */
  mud: 0.45,
  dry: 0.08,
  /** How long the mud takes to dry, s. */
  dries: 900,
  /** How much dust each raises, beside a car on a dirt road. */
  dust: { truck: 1.1, pusher: 0.8 },
  /** How large a heap is that is full, m. */
  heap: { long: 4.6, wide: 3.8 },
} as const;
const METERS_PER_DEGREE = 111_320;
/** The tile that a building's own place is told by. */
const ZOOM = 16;
const TRUCKS = [Paint.orange, Paint.blue, Paint.white] as const;

type GroundSite = Site<Pick<TileLife, 'tile' | 'perMeter' | 'wading'>>;
/** A building's site, in a tile of its own: it needs nothing else that is there. */
function siteOf(ground: BuildingGround, building: GroundBuilding, i: number): GroundSite {
  const { at, way, long, deep, storeys } = building;
  const { behind, before, aside } = CLEARED.lot;
  const size = 2 ** ZOOM,
    lat = (at[1] * Math.PI) / 180;
  const tile = {
    ...{ z: ZOOM, x: Math.floor(((at[0] + 180) / 360) * size) },
    y: Math.floor(((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * size),
  };
  const perMeter = 1 / metersPerUnit(tile);
  const { x, y } = lngLatToTile(tile, ...at);
  const [hx, hy] = [Math.cos(way), Math.sin(way)];
  // The yard is on its left, so all of it reaches farther there than behind the building.
  const off = ((behind - before) / 2) * perMeter;
  const id = `${ground.id}/${i}`;
  return new Site(
    { tile, perMeter },
    {
      ...{ id, seed: hashString(id) >>> 0, x: x - hy * off, y: y + hx * off, hx, hy },
      ...{ long, deep, storeys, flat: true, lot: [long + 2 * aside, deep + behind + before] },
    },
    0,
  );
}

type Bubble = { id: string; mood: EmojiMood; says?: DialogueWork; poke?: true; until: number };

export class BuildingWork implements GroundWork {
  private readonly plane: ReturnType<typeof localMetricProjection>;
  private readonly ring: readonly Spot[];
  private readonly box: LngLatBounds;
  private readonly seed: number;
  private readonly lanes: Lanes;
  private readonly sites: readonly {
    building: GroundBuilding;
    site: GroundSite;
    now?: BuildingProgress;
  }[];
  private readonly heap: Heap;
  private readonly push: Spot;
  private readonly middle: readonly [number, number];
  private trucks: Hauler[] = [];
  /** The first of them loads the trucks. */
  private shovels: Shovel[] = [];
  private pusher: Pusher | undefined;
  private away = 0;
  private time = 0;
  private open = false;
  private wet = 0;
  /** How many days ahead it is shown, and since when, s. */
  private ahead: number | undefined;
  private rested = Infinity;
  /** The day of the city, with the hours that have been worked of it. */
  private day = 0;
  private readonly bubbles = new Map<object, Bubble>();
  private said = 0;
  private readonly told = new WeakMap<Hauler, string>();

  constructor(
    private readonly ground: BuildingGround,
    private readonly world: Pick<CrashWorld, 'view'> & Partial<Pick<CrashWorld, 'tiles'>>,
  ) {
    this.plane = localMetricProjection(ground.ring[0]!);
    this.ring = ground.ring.map((at) => this.meters(at));
    this.seed = hashString(ground.id) >>> 0;
    const [lngs, lats] = [0, 1].map((axis) => ground.ring.map((at) => at[axis]!)) as [number[], number[]]; // prettier-ignore
    this.box = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
    this.lanes = new Lanes(ground.haul.map((at) => this.meters(at)), this.ring); // prettier-ignore
    const { at, way } = this.lanes.end('tips');
    this.heap = { at: plus(at, way, 1.2), much: 0 };
    this.push = this.meters(ground.push);
    this.middle = ground.haul[ground.haul.length >> 1]!;
    this.sites = ground.buildings.map((building, i) => ({ building, site: siteOf(ground, building, i) })); // prettier-ignore
  }
  private meters(at: readonly [number, number]): Spot {
    const [x, y] = this.plane.to(at);
    return [x, -y];
  }
  private lngLat([x, y]: Spot): [number, number] {
    return this.plane.from([x, -y]);
  }

  covers([lng, lat]: readonly [number, number]): boolean {
    const [west, south, east, north] = this.box;
    if (lng < west || lng > east || lat < south || lat > north) return false;
    return insideOf(this.ring, ...(this.meters([lng, lat]) as [number, number])) > 0;
  }

  step(dt: number, env: LifeEnv, zoom: number = LIFE_ZOOM.vehicle.min) {
    const { today, minutes, windPreset, rain, ahead = 0 } = env;
    if (today === undefined || minutes === undefined) return this.clear();
    if (zoom < LIFE_ZOOM.vehicle.min || !this.near(this.world.view()?.bounds)) {
      if ((this.away += dt) > CLEARED.gone) this.clear();
      return;
    }
    this.away = 0;
    this.time += dt;
    const [from, to] = this.ground.hours;
    const worked = (minutes / 60 - from) / (to - from);
    const open = (this.open = worked >= 0 && worked < 1 && rain < CLEARED.rain && windPreset !== 'storm' && !this.flooded()); // prettier-ignore
    this.day = today + ahead + Math.min(1, Math.max(0, worked));
    this.wet = Math.max(rain, this.wet - dt / CLEARED.dries);
    // On the way to another month nobody is seen to come and go with every day.
    this.rested = ahead === (this.ahead ?? ahead) ? this.rested + dt : 0;
    this.ahead = ahead;
    const flying = this.rested < LEAP.rests;
    for (const one of this.sites) {
      const { site, building } = one,
        { began, days, storeys } = building;
      site.age = Math.floor(this.day) - began;
      one.now = site.age < 0 ? undefined : buildingAt((this.day - began) / days, storeys, true);
      if (one.now) site.step(dt, one.now, open, flying);
    }
    if (!this.shovels.length) this.begin(open);
    for (const [i, shovel] of this.shovels.entries())
      shovel.step(dt, open, i ? undefined : () => this.bed(shovel));
    this.pusher?.step(dt, open);
    this.haul(dt, open);
  }
  /** Whether water stands on it, as on the smaller sites. */
  private flooded(): boolean {
    for (const { tile, wading } of this.world.tiles?.values() ?? []) {
      if (!wading) continue;
      const { x, y } = lngLatToTile(tile, ...this.middle);
      if (x >= 0 && y >= 0 && x < EXTENT && y < EXTENT) return wading.depth(x, y) - FLOOD.kerb > WADE.wet; // prettier-ignore
    }
    return false;
  }
  private near(view: LngLatBounds | undefined): boolean {
    if (!view) return false;
    const [west, south, east, north] = view,
      off = CLEARED.near / METERS_PER_DEGREE,
      { box } = this;
    return box[0] < east + off && box[2] > west - off && box[1] < north + off && box[3] > south - off; // prettier-ignore
  }

  /** As the visitor comes there they are at it: one truck is being loaded, and the others are on their way. */
  private begin(open: boolean) {
    const { ground, seed, lanes } = this;
    const own = (tag: number) => sample(seed, 1, tag);
    const { at, way } = lanes.end('loads');
    const facing = ([x, y]: Spot) => Math.atan2(y, x);
    this.shovels = [
      new Shovel(seed + 1, at, facing(way), own(1) < 0.5 ? 1 : -1),
      ...ground.digs.map(([stands, digs], i) => {
        const [from, to] = [this.meters(stands), this.meters(digs)];
        return new Shovel(seed + 2 + i, from, facing([to[0] - from[0], to[1] - from[1]]), own(2 + i) < 0.5 ? 1 : -1); // prettier-ignore
      }),
    ];
    this.heap.much = open ? 0.4 : 1;
    const taken = () => this.trucks.some((truck) => truck.holds('tips'));
    this.pusher = new Pusher(seed + 9, this.heap, this.push, taken);
    this.trucks = Array.from({ length: ground.trucks }, (_, i) => {
      const own = seed + 20 + i;
      if (!i) return new Hauler(own, lanes, 'loads', 0.2);
      // By turns full on the way there, and empty on the way back.
      const full = i & 1;
      return new Hauler(own, lanes, full ? 'tips' : 'loads', full, 0.35 + 0.3 * sample(own, 0, 1));
    });
  }

  /** Where the bed of the truck is that is being loaded. */
  private bed({ at }: Shovel): Drop | undefined {
    const truck = this.trucks.find((one) => one.loading);
    if (!truck) return;
    const [x, y] = plus(truck.pose.at, truck.pose.way, -1.2);
    const [dx, dy] = [x - at[0], y - at[1]];
    return {
      ...{ turn: Math.atan2(dy, dx), reach: Math.hypot(dx, dy), high: 3.6 },
      put: () => {
        truck.load = Math.min(1, truck.load + 1 / DUMPS.buckets);
        if (truck.load > 0.99) truck.load = 1;
      },
    };
  }

  private haul(dt: number, open: boolean) {
    const { trucks, heap, pusher } = this;
    for (const truck of trucks) {
      const others = trucks.filter((one) => one !== truck);
      const free = !others.some((one) => one.holds(truck.end)) && !(truck.end === 'tips' && pusher?.inWay); // prettier-ignore
      const before = Math.min(...others.map((one) => one.part === 'ahead' && one.end === truck.end && one.at > truck.at ? one.at : Infinity)); // prettier-ignore
      truck.step(dt, open, free, before, (much) => (heap.much = Math.min(1, heap.much + much)));
      this.remark(truck);
    }
  }

  /** Somebody calls a truck back, its driver is off with a full load, and on the way there is the mud or the dust. */
  private remark(truck: Hauler) {
    const { part, end, at } = truck,
      goes = part === 'ahead' && at > 25 ? 'far' : part,
      now = `${goes}/${end}`;
    if (this.told.get(truck) === now) return;
    const first = !this.told.has(truck);
    this.told.set(truck, now);
    if (first || sample(this.seed, Math.round(this.time * 10), 6) >= CLEARED.says) return;
    const { wet } = this;
    if (goes === 'backs') this.bubble(truck, 'slowly', 'backing-up');
    else if (goes === 'ahead' && end === 'tips') this.bubble(truck, 'thumbs', 'loaded');
    else if (goes === 'far' && wet > CLEARED.mud) this.bubble(truck, 'tired', 'muddy');
    else if (goes === 'far' && wet < CLEARED.dry) this.bubble(truck, 'tired', 'dusty');
  }
  private bubble(owner: object, mood: EmojiMood, says?: DialogueWork, poke?: true) {
    const id = `${this.ground.id}/${this.said++}`;
    this.bubbles.set(owner, { id, mood, until: this.time + CLEARED.bubble, ...(says && { says }), ...(poke && { poke }) }); // prettier-ignore
  }
  /** Whoever drives waves, or sweats at the levers. Nobody sits in one that rests. */
  tapped(owner: object): TapReply | undefined {
    if (!this.open) return;
    const { shovels, pusher, trucks } = this;
    const mood = trucks.some((one) => one === owner) ? 'wave' : owner === pusher || shovels.some((one) => one === owner) ? 'working' : undefined; // prettier-ignore
    if (!mood) return;
    this.bubble(owner, mood, undefined, true);
    return { mood, temper: 0 };
  }

  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    present: (owner: object, agent: VisibleAgent) => VisibleAgent,
    talk?: GroundTalk,
  ) {
    for (const [owner, { until }] of this.bubbles) if (this.time > until) this.bubbles.delete(owner); // prettier-ignore
    if (!this.shovels.length || (bounds && !this.near(bounds))) return;
    if (zoom >= BUILDING.shown)
      for (const { site, building, now } of this.sites)
        if (now) admitted.push(...site.agents(now, zoom, site.age < building.days));
    if (bandVisibility(LIFE_ZOOM.vehicle, zoom) < 1) return;
    const says = (owner: object, agent: VisibleAgent) => {
      const bubble = this.bubbles.get(owner);
      if (bubble && talk) {
        const { id, mood } = bubble;
        const all = (bubble.says && talk.lines.get(bubble.says)) ?? [];
        const line = all[Math.floor(sample(hashString(id), 0, 13) * all.length)];
        if (line) agent.speech = { id, exchangeId: line.id, line: 0 };
        else if (talk.emoji) agent.emoji = { id, subject: 'driver', mood, event: true, ...(bubble.poke && { poke: true }) }; // prettier-ignore
      }
      return present(owner, agent);
    };
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90],
      margin = 14 / METERS_PER_DEGREE;
    const place = (at: Spot, [x, y]: Spot) => {
      const [lng, lat] = this.lngLat(at);
      if (lng < west - margin || lng > east + margin) return;
      if (lat < south - margin || lat > north + margin) return;
      const [ahead, side] = [this.lngLat([at[0] + x, at[1] + y]), this.lngLat([at[0] - y, at[1] + x])]; // prettier-ignore
      return { lng, lat, ahead, side, flap: 0 };
    };
    const { heap, pusher, shovels, trucks, seed, open } = this,
      { dust } = CLEARED;
    // What lies there is under those who drive about.
    const lies = (at: Spot, way: Spot, much: number, i: number) => {
      const where = much > 0.05 && place(at, way),
        grown = 0.45 + 0.55 * Math.sqrt(much);
      if (where) admitted.push({ ...where, kind: 'person', prop: 'works', drawSeed: drawSeedOf(seed, 40 + i), works: { kind: 'soil', length: CLEARED.heap.long * grown, width: CLEARED.heap.wide * grown, amount: much }, fieldLabel: 'Earth (simulated)' }); // prettier-ignore
    };
    lies(heap.at, [0, 1], heap.much, 0);
    for (const [i, shovel] of shovels.entries()) {
      const { at, way } = shovel.beside;
      lies(at, [-way[1], way[0]], shovel.heap, 1 + i);
    }
    if (pusher?.load) lies(pusher.load.at, [-pusher.way[1], pusher.way[0]], pusher.load.amount, 9);
    const parked = !open && { parked: true as const };
    const pushes = pusher && place(pusher.at, pusher.way);
    if (pushes) {
      const { goes, load } = pusher;
      admitted.push(
        says(pusher, {
          ...{ ...pushes, kind: 'vehicle', vehicle: 'bulldozer', paint: Paint.yellow, alone: true },
          ...(goes ? { dusty: dust.pusher } : parked),
          ...(goes === 'back' && { backs: true }),
          fieldLabel: `Bulldozer ${!goes ? 'waiting' : load ? 'spreading earth' : 'at work'} (simulated)`,
        }),
      );
    }
    for (const truck of trucks) {
      const { pose, v, load, tipping, loading, backs, end } = truck;
      const where = place(pose.at, pose.way);
      if (!where) continue;
      const rests = !open && v < 0.05 && !tipping;
      const does = rests ? 'waiting' : tipping ? 'tipping its load' : loading ? 'being loaded' : backs ? 'backing up' : load ? 'with a load of earth' : 'on its way back'; // prettier-ignore
      admitted.push(
        says(truck, {
          ...{ ...where, kind: 'vehicle', vehicle: 'dumptruck', paint: TRUCKS[truck.seed % 3]! },
          earth: tipping || (end === 'tips' && truck.part === 'shuts') ? 'tips' : load,
          ...(v > 1 && { dusty: dust.truck * Math.min(1, v / 4) }),
          ...(rests && parked),
          ...(backs && { backs: true }),
          tips: tipping,
          fieldLabel: `Dump truck ${does} (simulated)`,
        }),
      );
    }
    for (const shovel of shovels) {
      const where = place(shovel.at, shovel.way);
      if (!where) continue;
      const { ahead, reach, up, full, part } = shovel,
        rests = part === 'rests' && !open;
      admitted.push(
        says(shovel, {
          ...{ ...where, kind: 'vehicle', vehicle: 'excavator', paint: Paint.yellow },
          arm: { reach, up, full, tracks: shovel.facing - ahead, digs: part === 'digs' },
          ...(rests && parked),
          fieldLabel: `Excavator ${rests ? 'waiting' : 'digging'} (simulated)`,
        }),
      );
    }
  }

  clear() {
    this.trucks = [];
    this.shovels = [];
    this.pusher = undefined;
    this.heap.much = 0;
    this.bubbles.clear();
  }
}
export { LANES };
