/**
 * Work on a landfill (SPEC.md §4 "Landfill"): garbage trucks come to it through the city's traffic,
 * back up to where they tip and drive off again, and bulldozers push what they leave over the edge.
 * On the streets a truck is a service vehicle (life/service-vehicles.ts); from where the road ends it
 * is driven from here, and going out it is one of the traffic again. Only in today's city, and only
 * near the view.
 */
import { bandVisibility, type DialogueChoice, type DialogueWork, type EmojiMood, type Landfill } from '@atlas/shared'; // prettier-ignore
import { lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import type { Pose } from '../../fields/way';
import type { Spot } from '../../fields/land';
import { LIFE_ZOOM } from '../config';
import { apart } from '../../math';
import type { CrashWorld } from '../crash';
import type { LngLatBounds } from '../procession';
import { drawSeedOf, hashString, sample } from '../random';
import type { TapReply } from '../tap';
import type { ServiceRun, ServiceStop, ServiceVehicles } from '../service-vehicles';
import type { LifeEnv, Mover, TileLife, VisibleAgent } from '../simulate';
import { Paint } from '../vehicles';
import { Digger, HEAP, Spreader } from './dozer';
import { Truck } from './truck';
import { Yard } from './yard';

export const LANDFILL = {
  /** Nobody comes while it is so far out of view, m, and all of it is over after so long, s. */
  near: 60,
  gone: 12,
  /** Zoomed out further than this no truck is sent. */
  zoom: 16,
  /** So many trucks are there at a time, those on their way counted, and so far apart they are sent, s. */
  trucks: 2,
  first: [6, 14],
  next: [35, 80],
  lost: [15, 30],
  /** It leaves the road so far before its end, m, or a little later. */
  before: 13,
  within: 3.5,
  /** None drives off while the next one has less than so far to go to there, m; that one waits so near. */
  clears: 90,
  waits: 26,
  /** How fast they drive on the street, and while the next one has to wait its turn, m/s. */
  pace: 4.2,
  creeps: 0.3,
  /**
   * Where one that leaves is on its lane again, m from the end, or this much along a shorter one; how
   * often it tries to get in, s, and after how many times it is given up.
   */
  joins: 15,
  short: 0.6,
  tries: 0.5,
  stuck: 120,
  /** A bubble shows for so long, s, and one says or shows something as often as this, 0-1. */
  bubble: 2.8,
  says: 0.6,
  /** How much dust each raises, beside a car on a dirt road. */
  dust: { truck: 0.7, digger: 1.1, spreader: 0.35 },
} as const;
const PAINTS = [Paint.green, Paint.white, Paint.blue] as const;
const METERS_PER_DEGREE = 111_320;
const LABELS = {
  in: 'Garbage truck at the landfill',
  backs: 'Garbage truck backing up to the landfill',
  tips: 'Garbage truck emptying its load',
  shuts: 'Garbage truck emptying its load',
  waits: 'Empty garbage truck',
  out: 'Empty garbage truck',
  gone: 'Empty garbage truck',
} as const;

/** What it needs of the world (life/world/works.ts `crashWorld`). */
export type LandfillWorld = Pick<
  CrashWorld,
  'tiles' | 'takeOver' | 'handBack' | 'forget' | 'view' | 'owns'
> & {
  readonly service: Pick<ServiceVehicles, 'send' | 'cancel' | 'remove' | 'wayLeft' | 'bodyOf'>;
};

/** The road that ends there: its line, which way along it leads in, and how long it is, m. */
type Mouth = { life: TileLife; line: number; dir: 1 | -1; length: number };

export class LandfillWork {
  private readonly yard: Yard;
  private readonly seed: number;
  private readonly dozers: { of: 'spreader' | 'digger'; dozer: Spreader | Digger }[] = [];
  private trucks: Truck[] = [];
  /** The one on its way there. */
  private run: ServiceRun | undefined;
  private wait: number | undefined;
  private sent = 0;
  private away = 0;
  private joining = 0;
  private tried = 0;
  private open = false;
  private mouth: Mouth | undefined;
  private readonly box: LngLatBounds;
  /** What a driver says or shows, and until when. */
  private readonly bubbles = new Map<object, { id: string; mood: EmojiMood; says?: DialogueWork; poke?: true; until: number }>(); // prettier-ignore
  private readonly told = new WeakMap<Truck, Truck['part']>();
  private time = 0;

  constructor(
    landfill: Landfill,
    private readonly world: LandfillWorld,
  ) {
    this.yard = new Yard(landfill);
    this.seed = hashString(landfill.id) >>> 0;
    const [lngs, lats] = [0, 1].map((axis) => landfill.yard.map((at) => at[axis]!)) as [number[], number[]]; // prettier-ignore
    this.box = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
  }

  step(
    dt: number,
    { today, minutes, windPreset }: Pick<LifeEnv, 'today' | 'minutes' | 'windPreset'>,
    zoom = Infinity,
  ) {
    // prettier-ignore
    if (today === undefined || minutes === undefined) return this.clear();
    if (!this.inReach()) {
      if ((this.away += dt) > LANDFILL.gone) this.clear();
      return;
    }
    this.away = 0;
    this.time += dt;
    const [from, to] = this.yard.landfill.hours;
    const open = (this.open = minutes >= from * 60 && minutes < to * 60 && windPreset !== 'storm');
    this.mouth = this.findMouth();
    if (!this.dozers.length) this.begin(open);
    this.coming(dt, open, zoom, today);
    for (const { dozer } of this.dozers) dozer.step(dt, open);
    this.haul(dt);
  }

  private between([least, most]: readonly [number, number], tag: number) {
    return least + (most - least) * sample(this.seed, this.sent, tag);
  }
  private inReach(): boolean {
    const view = this.world.view();
    if (!view) return false;
    const [west, south, east, north] = view.bounds,
      off = LANDFILL.near / METERS_PER_DEGREE,
      { box } = this;
    return box[0] < east + off && box[2] > west - off && box[1] < north + off && box[3] > south - off; // prettier-ignore
  }
  /** The tile that has the end of the road, for as long as that tile is there. */
  private findMouth(): Mouth | undefined {
    const { mouth, world } = this;
    const lives = [...world.tiles.values()];
    if (mouth && lives.includes(mouth.life)) return mouth;
    const end = this.yard.landfill.way[0]!;
    for (const life of lives) {
      const { geo, perMeter } = life,
        at = lngLatToTile(life.tile, ...end);
      if (!world.owns(life, { x: at.x / perMeter, y: at.y / perMeter })) continue;
      for (let line = 0; line < geo.kinds.length; line++) {
        const [first, last] = [geo.starts[line]!, geo.starts[line + 1]! - 1];
        for (const [i, dir] of [
          [last, 1],
          [first, -1],
        ] as const)
          // prettier-ignore
          if (Math.hypot(geo.coords[2 * i]! - at.x, geo.coords[2 * i + 1]! - at.y) < 3 * perMeter)
            return { life, line, dir, length: life.lineLength(line) / perMeter };
      }
    }
    return undefined;
  }

  /** As the visitor comes there they are at it: one truck stands at the face. */
  private begin(open: boolean) {
    const { yard, seed, mouth } = this;
    this.dozers.push({ of: 'spreader', dozer: new Spreader(seed, yard) });
    if (yard.push) this.dozers.push({ of: 'digger', dozer: new Digger(seed + 1, ...yard.push) });
    if (!open || !mouth) return;
    const mover = this.driver(mouth);
    if (mover) this.trucks.push(new Truck(mover, yard, yard.pads[Math.floor(sample(seed, 0, 2) * yard.pads.length)]!, undefined, seed)); // prettier-ignore
  }
  /** One on its lane on the way out, before it is among the traffic. */
  private driver({ life, line, dir, length }: Mouth): Mover | undefined {
    const { perMeter: pm } = life,
      seed = hashString(`${this.seed}/${this.sent}`) >>> 0,
      paint = PAINTS[Math.floor(sample(seed, 0, 1) * PAINTS.length)]!;
    const back = dir === 1 ? -1 : 1,
      joins = joinsAt(length);
    return life.placeSeed(
      {
        ...{ kind: 'vehicle', vehicle: 'garbagetruck', line, dir: back, from: 0, d: 0 },
        ...{
          speed: LANDFILL.pace * pm,
          v: 0,
          extra: true,
          paint,
          lane: 0,
          pause: 0,
          rank: 0,
          x: 0,
          y: 0,
          hx: 1,
          hy: 0,
        },
        routing: { seed, turns: 0 },
      },
      (back === 1 ? joins : length - joins) * pm,
    );
  }

  /** Sends the next one, and takes it off the road where that ends. */
  private coming(dt: number, open: boolean, zoom: number, today: number) {
    const { run, mouth, world, trucks } = this;
    if (!run) {
      this.wait ??= this.between(LANDFILL.first, 3);
      if (this.wait > 0) this.wait -= dt;
      const free = trucks.length < LANDFILL.trucks && this.free();
      if (!open || !mouth || !free || this.wait > 0 || zoom < LANDFILL.zoom) return;
      this.sent++;
      const id = `landfill/${today}/${this.sent}`,
        seed = hashString(id) >>> 0,
        { life, line, dir, length } = mouth;
      const along = Math.max(1, length - LANDFILL.before) * life.perMeter,
        p = life.pointAt(line, dir === 1 ? along : length * life.perMeter - along);
      const stop: ServiceStop = {
        ...{ at: tileToLngLat(life.tile, p), heading: [p.hx * dir, p.hy * dir] },
        ...{ through: true, seconds: 0 },
      };
      this.run = world.service.send({
        ...{ id, seed, craft: 'garbagetruck' },
        paint: PAINTS[Math.floor(sample(seed, 0, 1) * PAINTS.length)]!,
        next: ({ made }) => (made ? 'on' : stop),
      });
      return;
    }
    const pad = this.free(),
      body = run.life && world.service.bodyOf(run);
    if (run.over || (!open && !run.life)) {
      if (!run.over) world.service.cancel(run.id);
      this.run = undefined;
      this.wait = this.between(LANDFILL.lost, 4);
      return;
    }
    if (!body || !run.life || !run.mover) return;
    const pose = this.poseOf(run.life, body),
      far = apart(pose.at, [0, 0]),
      busy = !pad || trucks.some(({ moves }) => moves);
    run.pace = far < LANDFILL.waits && busy ? LANDFILL.creeps : LANDFILL.pace;
    if (run.life !== mouth?.life || run.mover.line !== mouth.line || run.mover.dir !== mouth.dir) return; // prettier-ignore
    if (far > LANDFILL.before + LANDFILL.within || busy) return;
    const { mover, life } = run,
      v = (mover.v ?? 0) / life.perMeter;
    // Its run is over by itself once it is off the street, and whoever follows it with the camera stays with it.
    world.takeOver(life, mover);
    delete mover.service;
    // Nobody comes for it once it has driven off.
    Object.assign(mover, { extra: true, speed: LANDFILL.pace * life.perMeter });
    this.run = undefined;
    this.wait = this.between(LANDFILL.next, 5);
    trucks.push(new Truck(mover, this.yard, pad, { pose, v }, hashString(run.id) >>> 0));
  }
  /** Where the next one tips: where the least lies. */
  private free() {
    const pads = this.yard.pads.filter(({ kept, heap }) => !kept && heap < 0.5);
    return pads.sort((a, b) => a.heap - b.heap)[0];
  }
  private poseOf(
    { tile, perMeter: pm }: TileLife,
    { x, y, hx, hy }: { x: number; y: number; hx: number; hy: number },
  ): Pose {
    // prettier-ignore
    return { at: this.yard.meters(tileToLngLat(tile, { x: x * pm, y: y * pm })), way: [hx, hy] };
  }

  /** Those off the road: one after another they drive off, back into the traffic. */
  private haul(dt: number) {
    const { trucks, mouth, world, run } = this;
    for (const truck of trucks) {
      truck.step(dt);
      this.remark(truck);
    }
    const next = trucks.find(({ part }) => part === 'waits');
    const left = run?.life ? (world.service.wayLeft(run) ?? Infinity) : Infinity;
    if (next && mouth && left > LANDFILL.clears && !trucks.some(({ moves }) => moves)) {
      const lane = this.driver(mouth);
      if (lane) {
        const { x, y, hx, hy } = mouth.life.pose(lane),
          pm = mouth.life.perMeter;
        next.leave(this.poseOf(mouth.life, { x: x / pm, y: y / pm, hx, hy }));
      }
    }
    const gone = trucks.find(({ part }) => part === 'gone');
    if (!gone) this.tried = 0;
    if (!gone || (this.joining -= dt) > 0) return;
    this.joining = LANDFILL.tries;
    const { life, line, dir, length } = mouth ?? {};
    if (
      life &&
      !world.handBack(life, gone.mover, line!, dir === 1 ? -1 : 1, joinsAt(length!), gone.v) &&
      ++this.tried < LANDFILL.stuck
    ) {
      // prettier-ignore
      gone.v = 0;
      return;
    }
    // With its road out of reach nobody sees it, either; and one that never gets in is given up.
    if (!life || this.tried >= LANDFILL.stuck) world.forget(gone.mover);
    this.tried = 0;
    trucks.splice(trucks.indexOf(gone), 1);
  }

  /** As it begins to back up somebody calls it on, and its driver is glad once it is empty. */
  private remark(truck: Truck) {
    const { part, mover } = truck;
    if (this.told.get(truck) === part) return;
    this.told.set(truck, part);
    if (part !== 'backs' && part !== 'shuts') return;
    if (sample(this.seed, Math.round(this.time * 10), 6) >= LANDFILL.says) return;
    if (part === 'backs') this.bubble(mover, 'slowly', 'backing-up');
    else this.bubble(mover, 'thumbs', 'emptied');
  }
  private bubble(owner: object, mood: EmojiMood, says?: DialogueWork, poke?: true) {
    const id = `${this.yard.landfill.id}/${Math.round(this.time * 10)}`;
    this.bubbles.set(owner, { id, mood, until: this.time + LANDFILL.bubble, ...(says && { says }), ...(poke && { poke }) }); // prettier-ignore
  }
  /** Somebody clicks on one of the vehicles there: its driver waves, or sweats at the levers. Nobody sits in one that rests. */
  tapped(owner: object): TapReply | undefined {
    const mood = this.trucks.some(({ mover }) => mover === owner) ? 'wave' : this.open && this.dozers.some(({ dozer }) => dozer === owner) ? 'working' : undefined; // prettier-ignore
    if (!mood) return;
    this.bubble(owner, mood, undefined, true);
    return { mood, temper: 0 };
  }

  /** Adds all there is to see of it. `present` has whoever is a vehicle be there for a click. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    present: (owner: object, agent: VisibleAgent) => VisibleAgent,
    talk?: { lines: ReadonlyMap<DialogueWork, readonly DialogueChoice[]>; emoji: boolean },
  ) {
    for (const [owner, { until }] of this.bubbles) if (this.time > until) this.bubbles.delete(owner); // prettier-ignore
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
    if (!this.dozers.length || bandVisibility(LIFE_ZOOM.vehicle, zoom) < 1) return;
    const { yard, trucks, seed } = this,
      { dust } = LANDFILL;
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90],
      margin = 12 / METERS_PER_DEGREE;
    const place = (at: Spot, [x, y]: Spot) => {
      const [lng, lat] = yard.lngLat(at);
      if (lng < west - margin || lng > east + margin) return;
      if (lat < south - margin || lat > north + margin) return;
      const [ahead, side] = [yard.lngLat([at[0] + x, at[1] + y]), yard.lngLat([at[0] - y, at[1] + x])]; // prettier-ignore
      return { lng, lat, ahead, side, flap: 0 };
    };
    // What lies there is under those who drive about.
    const lies = (kind: 'dump' | 'soil', at: Spot, way: Spot, amount: number, i: number) => {
      const where = place(at, way);
      const grown = 0.45 + 0.55 * Math.sqrt(amount);
      if (where) admitted.push({ ...where, kind: 'person', prop: 'works', drawSeed: drawSeedOf(seed, 40 + i), works: { kind, length: HEAP.long * grown, width: HEAP.wide * grown, amount }, fieldLabel: kind === 'dump' ? 'Garbage' : 'Earth' }); // prettier-ignore
    };
    for (const [i, { heap, along }] of yard.pads.entries())
      if (heap > 0.05) lies('dump', yard.at(along, HEAP.deep), yard.face, heap, i);
    for (const [i, { of, dozer }] of this.dozers.entries()) {
      const { load, way } = dozer;
      if (load) lies(of === 'digger' ? 'soil' : 'dump', load.at, [-way[1], way[0]], load.amount, 20 + i); // prettier-ignore
    }
    for (const { of, dozer } of this.dozers) {
      const where = place(dozer.at, dozer.way);
      if (!where) continue;
      const { goes } = dozer;
      const does = !goes ? 'waiting' : dozer.load ? (of === 'digger' ? 'pushing earth' : 'pushing garbage') : 'at work'; // prettier-ignore
      admitted.push(
        says(dozer, {
          ...{ ...where, kind: 'vehicle', vehicle: 'bulldozer', paint: Paint.yellow },
          ...(goes ? { dusty: dust[of] } : !this.open && { parked: true }),
          ...(goes === 'back' && { backs: true }),
          fieldLabel: `Bulldozer ${does} (simulated)`,
        }),
      );
    }
    for (const { mover, pose, part, v } of trucks) {
      const where = place(pose.at, pose.way);
      if (!where) continue;
      admitted.push(
        says(mover, {
          ...{ ...where, kind: 'vehicle', vehicle: 'garbagetruck', paint: mover.paint },
          ...(v > 1 && { dusty: dust.truck }),
          ...(part === 'backs' && { backs: true }),
          tips: part === 'tips',
          ...(part === 'tips' && { loading: true }),
          fieldLabel: `${LABELS[part]} (simulated)`,
        }),
      );
    }
  }

  clear() {
    if (this.run) this.world.service.remove(this.run.id);
    for (const { mover } of this.trucks) this.world.forget(mover);
    for (const pad of this.yard.pads) Object.assign(pad, { heap: 0, kept: undefined });
    this.run = this.wait = this.mouth = undefined;
    this.tried = 0;
    this.trucks = [];
    this.dozers.length = 0;
    this.bubbles.clear();
  }
}

const joinsAt = (length: number) => Math.min(LANDFILL.joins, LANDFILL.short * length);
