/**
 * Road accidents (SPEC.md §4 "Road accidents"): now and then two vehicles bump on a street with a
 * lane each way, a queue builds behind them, and the police and a tow truck clear it all away. Nobody
 * is ever hurt. This looks for a street with room for that and for two who drive there one behind the
 * other; what happens then is told in life/crash-scene.ts. Only where the city's pack has them, and
 * only in today's city; without them nothing here runs, and nobody's day is any different.
 */
import {
  bandVisibility,
  type DialogueChoice,
  type DialogueWork,
  type EmojiMood,
  type RuntimeAccidents,
} from '@atlas/shared';
import { tileToLngLat } from '../raster/tile-space';
import type { LifeViewContext } from './births';
import { laneOffset, LIFE_ZOOM } from './config';
import { beaconOf, type Bubble, type Car } from './crash-actors';
import type { Gathering } from './crash-play';
import { CRASH, CrashScene, type SceneWorld } from './crash-scene';
import { bumpFor, CrashStreet, type StreetPlace } from './crash-street';
import { Detours } from './detours';
import { inTile, LifeLine } from './geometry';
import { findRoad, narrowFits, type Narrow, type Narrows } from './narrows';
import type { Call, Outings, OutingState } from './outings';
import type { Point } from './occupancy';
import { Passersby, type Passage } from './passersby';
import type { LngLatBounds } from './procession';
import { hashString, sample } from './random';
import type { ServiceRun, ServiceStop } from './service-vehicles';
import type { LifeEnv, Mover, TileLife, VisibleAgent } from './simulate';
import type { TapReply } from './tap';
import { VEHICLES, type CraftType } from './vehicles';

export const ACCIDENT = {
  /** Only this near does one begin, and it goes on wherever vehicles show. */
  zoom: 17,
  /** How long it takes to the first, s, and until it looks for another street when there was none. */
  first: [14, 30],
  retry: 15,
  /** How much of the street is taken, m: along it, over its curb, and next to the tow truck. */
  length: 24,
  curb: 0.7,
  beside: 0.75,
  /** The street is at least so wide, m, and has so much of itself in view on either side. */
  wide: 6,
  shows: 20,
  /** Places are so far apart, m; so many are tried in a step, and so many at all. */
  every: 6,
  tries: 6,
  most: 400,
  /** One in the middle of the view is better than one at its edge, and chance counts this much. */
  whim: 0.45,
  /**
   * A long street before it has room for a queue, and one after it for those who have been past it: at
   * most so much counts one that has less than so many m of either.
   */
  room: { before: [0.7, 60], after: [0.45, 40] },
  /** So far from any other narrow place, m. */
  apart: 130,
  /** How long it takes at most to find out how everyone gets past it, and for two to come along, s. */
  measures: 4,
  casting: 80,
  /** How often two are sent there before it looks elsewhere. */
  pairs: 2,
  /** How fast they come, m/s: the first one, while the other catches up or is far behind, and that one. */
  pace: { lead: 6.8, waits: 3.4, crawls: 2.2, rear: 10 },
  /** So near they are one behind the other, m; and so far off the middle of what is fenced off they may end. */
  gap: [2.5, 15],
  off: 0.9,
  /** Once the first is so near, m, others come along as well. */
  others: 70,
  /** From so far before the stop, m, on nobody else comes along behind them. */
  alone: 25,
  /** How fast the one behind has to be, m/s. */
  least: 4.5,
  /** It is over once it has been this far out of view, m, for so long, s. */
  far: 90,
  lost: 12,
  /** At most so many of them speak and show how they are at a time. */
  says: 1,
  moods: 2,
} as const;
/** Who can be the first of them. */
const LEADS: ReadonlySet<CraftType> = new Set(['car', 'jeepney', 'truck']);
/** What people say in these moods is about something else. */
const WORDLESS: ReadonlySet<EmojiMood> = new Set(['scared', 'relaxed', 'crying', 'working']);
const METERS_PER_DEGREE = 111_320;
/** So near to either end of its line nothing fits, m. */
const ENDS = 36;

export type CrashWorld = Omit<SceneWorld, 'gather'> & {
  readonly tiles: ReadonlyMap<string, TileLife>;
  readonly narrows: Pick<Narrows, 'set' | 'get' | 'drop' | 'all'>;
  readonly outings: Pick<Outings, 'callOut' | 'send' | 'whoIs' | 'onward' | 'recall'>;
  owns(life: TileLife, p: Point): boolean;
  closes(life: TileLife): boolean;
  /** The fire trucks are out: the streets are full enough. */
  busy(): boolean;
  /** One that anyone could see, and that is up to nothing but driving along. */
  free(life: TileLife, m: Mover): boolean;
  view(): LifeViewContext | undefined;
};

/** A street that will do, and where on it. */
type Site = { place: StreetPlace; fence: Narrow; seed: number };
type Casting = {
  site: Site;
  street: CrashStreet;
  time: number;
  /** Those who were sent there so far: the first of the two and the other. */
  pairs: number;
  lead?: ServiceRun;
  rear?: ServiceRun;
  /** The two of them, once they are nearly there: whoever comes behind them stops short of it. */
  lets?: ReadonlySet<Mover> | undefined;
  /** Whoever comes along after them. */
  passersby?: Passersby;
};

export class Crash {
  scene?: CrashScene | undefined;
  private time = 0;
  /** When the next one is due, s; none before anyone has looked at the city for a moment. */
  private due?: number | undefined;
  private search?: Generator<Site | undefined, void, void> | undefined;
  private casting?: Casting | undefined;
  /** How long it has been out of sight, s. */
  private away = 0;
  /** The tile whose drivers know about it. */
  private jams?: TileLife | undefined;
  private passersby?: Passersby | undefined;
  private count = 0;
  /** Where none could come about, not to be tried again. */
  private readonly spent = new Set<string>();
  /** What has been in one and drives on, for as long as it is around. */
  private readonly marked = new WeakMap<Mover, Car>();

  constructor(
    private readonly config: RuntimeAccidents,
    private readonly world: CrashWorld,
  ) {}

  /** Whether one of the vehicles is out of the traffic for it. */
  has(m: Mover) {
    return !!this.scene?.has(m);
  }
  /** Has one come about as soon as there is a street for it. */
  soon() {
    if (!this.scene) this.due = this.time;
  }

  step(dt: number, env: Pick<LifeEnv, 'today' | 'ahead'>, zoom = ACCIDENT.zoom as number) {
    this.time += dt;
    if (env.today === undefined || env.ahead) return this.clear();
    if (this.scene) return this.goOn(dt);
    if (this.world.busy()) return this.giveUp();
    const { first } = ACCIDENT,
      seed = hashString(`crash/${env.today}/${this.count}`);
    this.due ??= this.time + first[0] + (first[1] - first[0]) * sample(seed, 0, 1);
    if (zoom < ACCIDENT.zoom) return this.giveUp();
    if (this.time < this.due) return;
    if (this.casting) return this.cast(this.casting, dt);
    this.search ??= this.places(seed);
    for (let i = 0; i < ACCIDENT.tries; i++) {
      const { value: site, done } = this.search.next();
      if (site) {
        this.world.narrows.set(CRASH, [site.fence]);
        this.casting = { site, street: new CrashStreet(site.place), time: 0, pairs: 0 };
      } else if (!done) continue;
      else {
        // Nowhere, for now: then wherever nobody got to in time is worth another try.
        this.due = this.time + ACCIDENT.retry;
        this.spent.clear();
      }
      this.search = undefined;
      return;
    }
  }

  // Looking for a street -------------------------------------------------------------------------

  /** Every place in view where one could come about, the best first; one at a time, as each takes a while. */
  private *places(seed: number): Generator<Site | undefined, void, void> {
    const { world } = this,
      view = world.view();
    if (!view) return;
    const [w, s, e, n] = view.bounds,
      shrink = Math.cos(((s + n) / 2) * (Math.PI / 180)) * METERS_PER_DEGREE,
      [wide, high] = [((e - w) * shrink) / 2, ((n - s) * METERS_PER_DEGREE) / 2],
      half = Math.min(wide, high);
    if (half < ACCIDENT.shows) return;
    const all: { place: StreetPlace; at: [number, number]; rank: number }[] = [];
    for (const life of world.tiles.values()) {
      const { geo, perMeter } = life;
      if (life.wading || world.closes(life)) continue;
      for (let line = 0; line < geo.kinds.length; line++) {
        if (geo.kinds[line]! > LifeLine.roadMinor || geo.navigationOnly?.[line]) continue;
        if (geo.oneway?.[line]) continue;
        const { count, span } = life.directionalLanes(line),
          length = life.lineLength(line) / perMeter;
        if (count !== 1 || 2 * span < ACCIDENT.wide) continue;
        for (let along = ENDS; along < length - ENDS; along += ACCIDENT.every) {
          const p = life.pointAt(line, along * perMeter);
          if (!inTile(p) || !world.owns(life, p)) continue;
          const at = tileToLngLat(life.tile, p),
            x = Math.abs(at[0] - (w + e) / 2) * shrink,
            y = Math.abs(at[1] - (s + n) / 2) * METERS_PER_DEGREE;
          if (x > wide - ACCIDENT.shows || y > high - ACCIDENT.shows) continue;
          if (this.spent.has(nameOf(at))) continue;
          const chance = sample(seed, all.length, 2),
            dir = sample(seed, all.length, 3) < 0.5 ? 1 : -1,
            from = dir === 1 ? along : length - along;
          const { before, after } = ACCIDENT.room,
            lacks = ([most, room]: readonly [number, number], has: number) =>
              most * Math.max(0, 1 - (has - ENDS) / room);
          const rank =
            Math.hypot(x / wide, y / high) +
            (ACCIDENT.whim * chance + lacks(before, from) + lacks(after, length - from));
          all.push({
            place: { life, line, dir, at: from },
            ...{ at, rank },
          });
        }
      }
    }
    all.sort((a, b) => a.rank - b.rank);
    for (const { place, at } of all.slice(0, ACCIDENT.most)) {
      yield;
      const { life, line, dir } = place;
      if (![...world.tiles.values()].includes(life)) return;
      const { span } = life.directionalLanes(line),
        { width, curb } = VEHICLES.towtruck,
        lane = laneOffset(2 * span, width, 0.5, curb),
        p = life.pointAt(line, dir === 1 ? place.at * life.perMeter : life.lineLength(line) - place.at * life.perMeter); // prettier-ignore
      const fence: Narrow = {
        ...{ id: `crash/${this.count}`, at, heading: [p.hx * dir, p.hy * dir] },
        ...{ length: ACCIDENT.length, waits: true },
        across: [lane - width / 2 - ACCIDENT.beside, span + ACCIDENT.curb],
      };
      if (this.crowded(at) || !narrowFits(life, fence)) continue;
      yield { place, fence, seed: hashString(`${fence.id}/${nameOf(at)}`) };
    }
  }
  /** Whether something else is in the way of the traffic near there. */
  private crowded([lng, lat]: readonly [number, number]) {
    for (const { at } of this.world.narrows.all()) {
      const x = (at[0] - lng) * Math.cos((lat * Math.PI) / 180);
      if (Math.hypot(x, at[1] - lat) * METERS_PER_DEGREE < ACCIDENT.apart) return true;
    }
    return false;
  }

  // Two who bump ---------------------------------------------------------------------------------

  /** How many pairs were sent somewhere by now. */
  private sent = 0;
  /** Not here, or not now: another street then. */
  private giveUp(spent = false) {
    const { casting } = this;
    this.search = undefined;
    if (!casting) return;
    this.casting = undefined;
    if (spent) this.spent.add(nameOf(casting.site.fence.at));
    this.world.narrows.set(CRASH, []);
    casting.passersby?.clear();
    for (const run of [casting.lead, casting.rear]) if (run) this.world.service.cancel(run.id);
  }
  private cast(casting: Casting, dt: number) {
    const { site } = casting,
      { life } = site.place,
      state = this.world.narrows.get(site.fence.id);
    casting.time += dt;
    if (![...this.world.tiles.values()].includes(life) || this.world.closes(life))
      return this.giveUp();
    if (!state) {
      if (casting.time > ACCIDENT.measures) this.giveUp(true);
      return;
    }
    if (!state.fits || !state.shared) return this.giveUp(true);
    if (this.bumps(casting, state.stops[0])) return;
    this.sends(casting);
    // It may just have been given up: then nobody is to be kept back there any more.
    if (this.casting !== casting) return;
    casting.passersby?.comes(dt);
    this.keepsBack(casting, state.stops[0]);
  }
  /** Whoever comes along behind the two would be right in it. */
  private keepsBack(casting: Casting, stops: number) {
    const { site, street, lead, rear } = casting,
      [first, second] = [lead?.mover, rear?.mover],
      along = second && street.along(second);
    const near = first && along !== undefined && along > -stops - ACCIDENT.alone && !lead!.made;
    if (!near) casting.lets = undefined;
    else if (!casting.lets?.has(first) || !casting.lets.has(second!))
      casting.lets = new Set([first, second!]);
    const { lets } = casting;
    this.world.narrows.set(CRASH, [{ ...site.fence, ...(lets && { lets }) }]);
  }
  /** Sends two there who drive one behind the other, and has them do so. */
  private sends(casting: Casting) {
    const { site, street, lead, rear } = casting,
      { fence, seed } = site,
      { pace, gap } = ACCIDENT,
      { service } = this.world;
    const gone = (run?: ServiceRun) => !run || !!run.over || run.made > 0;
    // One of them is by without the other, or it is still so far off that it won't be there in time.
    const left = Math.max(...[lead, rear].map((run) => (run && service.wayLeft(run)) ?? 0)),
      late = left / pace.lead > ACCIDENT.casting * casting.pairs - casting.time;
    if (late || gone(lead) || gone(rear)) {
      for (const run of [lead, rear]) if (run) service.cancel(run.id);
      if (casting.pairs >= ACCIDENT.pairs) return this.giveUp(true);
      casting.time = ACCIDENT.casting * casting.pairs;
      casting.pairs++;
      // Those who were sent there before may still be about.
      const k = this.sent++;
      const stop: ServiceStop = {
        ...{ at: fence.at, heading: fence.heading, through: true, seconds: 0 },
      };
      const next = ({ made }: ServiceRun) => (made ? ('done' as const) : stop);
      const send = (name: string, craft: CraftType, tag: number, behind?: string) => {
        const { paints } = VEHICLES[craft],
          own = hashString(`${fence.id}/${name}/${k}`);
        return service.send({
          ...{ id: `${fence.id}/${name}/${k}`, seed: own, next, craft: craft as 'car' },
          paint: paints[Math.floor(sample(seed, k, tag) * paints.length)]!,
          ...(behind && { behind }),
        });
      };
      const kinds = ['jeepney', 'car', 'truck', 'jeepney'] as const;
      casting.lead = send('lead', kinds[Math.floor(sample(seed, k, 20) * kinds.length)]!, 21);
      casting.rear = send('rear', 'car', 22, casting.lead.id);
      return;
    }
    if (!lead || !rear) return;
    // Others are out and about as well, and are there soon after them.
    const { at, heading } = fence,
      passages = [heading, [-heading[0], -heading[1]]].map((way) => ({ at, heading: way as Passage['heading'] })) as [Passage, Passage]; // prettier-ignore
    const along = (run: ServiceRun) => run.mover && street.along(run.mover);
    const [first, second] = [along(lead), along(rear)];
    if (first !== undefined && first > -ACCIDENT.others && rear.mover)
      casting.passersby ??= new Passersby(service, passages, `${fence.id}/${this.sent}`, seed);
    // The first one takes its time until the other is right behind it.
    const [ahead, behind] = [service.wayLeft(lead), service.wayLeft(rear)],
      apart = second === undefined || first === undefined ? (behind ?? 0) - (ahead ?? 0) : first - second; // prettier-ignore
    const slowly = apart > gap[1] + 25 || (first !== undefined && first > -45);
    lead.pace = apart < gap[1] + 4 ? pace.lead : slowly ? pace.crawls : pace.waits;
    rear.pace = pace.rear;
  }
  /** Whether two are there now who can bump just here: then they do. */
  private bumps({ site, street }: Casting, stops: number): boolean {
    const { world } = this,
      { life } = site.place,
      { gap, off, least } = ACCIDENT;
    const line = life.movers
      .flatMap((m) => {
        const along = m.kind === 'vehicle' && m.vehicle ? street.along(m) : undefined;
        if (along === undefined || along < -stops - 60 || along > 30) return [];
        const { length } = VEHICLES[m.vehicle!];
        return [{ m, along, length, v: (m.v ?? 0) / life.perMeter }];
      })
      .sort((a, b) => b.along - a.along);
    for (const [i, lead] of line.entries()) {
      const rear = line[i + 1];
      if (!rear || rear.m.vehicle !== 'car' || !LEADS.has(lead.m.vehicle!)) continue;
      const pair = {
        ...{ front: lead.along - lead.length / 2, frontSpeed: lead.v },
        ...{ rear: rear.along + rear.length / 2, rearSpeed: rear.v },
      };
      const between = pair.front - pair.rear;
      if (between < gap[0] || between > gap[1] || rear.v < least) continue;
      // About where it would stand by itself: only there it is worth finding out.
      const by = pair.front + (lead.v * lead.v) / 13 + 0.1 * lead.v;
      if (by < -3 || by > off + 0.5) continue;
      const bump = bumpFor(pair);
      if (!bump || Math.abs(bump.ends) > off) continue;
      const after = line[i + 2];
      // Whoever comes next stands at the stop by now, or has to be able to get to stand there.
      if (after && after.along + after.length / 2 + (after.v * after.v) / 5 - 1 > -stops) continue;
      // And nobody drives right before them.
      const before = line[i - 1];
      if (before && before.along - before.length / 2 < lead.along + lead.length / 2 + 9) continue;
      const stands = [lead, rear].map(({ m }) => street.of(life.pose(m)));
      if (stands.some(({ turn }) => Math.abs(turn) > 0.09)) continue;
      if (![lead, rear].every(({ m }) => world.free(life, m))) continue;
      this.begins(site, street, [lead, rear], stands, bump.notices);
      return true;
    }
    return false;
  }
  private begins(
    { fence: { waits: _, ...fence }, seed }: Site,
    street: CrashStreet,
    pair: readonly { m: Mover; v: number }[],
    stands: ReturnType<CrashStreet['of']>[],
    notices: number,
  ) {
    const { life } = street.place;
    const [lead, rear] = pair.map(({ m, v }, i) => ({ mover: m, speed: v, stand: stands[i]! })) as [
      ConstructorParameters<typeof CrashScene>[3],
      ConstructorParameters<typeof CrashScene>[3],
    ];
    // The other one that was sent there drives on, if it isn't one of them.
    const { casting } = this;
    for (const run of [casting?.lead, casting?.rear])
      if (run && !pair.some(({ m }) => m === run.mover)) this.world.service.cancel(run.id);
    this.passersby = casting?.passersby;
    this.casting = undefined;
    this.away = 0;
    this.world.takeOver(life, lead.mover);
    this.world.takeOver(life, rear.mover);
    this.scene = new CrashScene(this.stage(), street, fence, lead, rear, notices, seed);
  }
  /** The world as the scene has it: whoever goes back into the traffic keeps what has happened to it. */
  private stage(): SceneWorld {
    const { world } = this;
    return {
      narrows: world.narrows,
      service: world.service,
      takeOver: (life, m) => world.takeOver(life, m),
      forget: (m) => world.forget(m),
      handBack: (life, m, ...where) => {
        const back = world.handBack(life, m, ...where),
          car = back && this.scene?.cars.find(({ mover }) => mover === m);
        if (car) this.marked.set(m, car);
        return back;
      },
      gather: (...what) => this.gather(...what),
    };
  }

  // While it goes on -----------------------------------------------------------------------------

  private goOn(dt: number) {
    const scene = this.scene!;
    this.away = this.sees(scene) ? 0 : this.away + dt;
    if (!this.settle(scene) || this.away > ACCIDENT.lost) return this.clear();
    const on = scene.step(dt);
    this.spreads(scene, dt);
    if (on) return;
    this.scene = undefined;
    this.passersby = undefined;
    this.over();
  }
  /** Has everyone around there know how long the queues are by now. */
  private spreads({ street, state, seed, open }: CrashScene, dt: number) {
    const { life, line, dir, at } = street.place;
    if (open || !state?.placed) return this.unjam();
    if (this.jams !== life) this.unjam();
    this.jams = life;
    const detours = (life.detours ??= new Detours(life)),
      length = life.lineLength(line) / life.perMeter,
      [own, others] = state.stops,
      { passersby } = this;
    detours.step(
      [
        { line, dir, stop: at - own, seed },
        { line, dir: dir === 1 ? -1 : 1, stop: length - at - others, seed: seed + 100 },
      ],
      dt,
      (m) => !m.emergency && (!m.service || !!passersby?.has(m)),
    );
    if (this.scene!.clears) passersby?.noMore();
    passersby?.comes(dt, this.scene!.directed);
    passersby?.looks(detours, life, [at, length - at], dt);
    for (const m of detours.changed) this.scene!.turnsOff(m);
  }
  private unjam() {
    if (this.jams) this.jams.detours = undefined;
    this.jams = undefined;
  }
  private over() {
    const [from, to] = this.config.every;
    this.count++;
    this.due = this.time + 60 * (from + (to - from) * sample(this.count, 0, 4));
  }
  /** Whether it is in view, or not far outside of it. */
  private sees({ street }: CrashScene): boolean {
    const view = this.world.view();
    if (!view) return true;
    const [lng, lat] = street.at({ along: 0, right: 0 }),
      [w, s, e, n] = view.bounds,
      margin = ACCIDENT.far / METERS_PER_DEGREE;
    return lng > w - margin && lng < e + margin && lat > s - margin && lat < n + margin;
  }
  /** Finds its street in the tile that shows it now; false if none does, or an event has closed it. */
  private settle({ street, fence }: CrashScene): boolean {
    const { world } = this,
      lives = [...world.tiles.values()];
    const { life } = street.place;
    const middle = (one: TileLife, line: number, dir: 1 | -1, at: number) =>
      one.pointAt(line, dir === 1 ? at * one.perMeter : one.lineLength(line) - at * one.perMeter);
    const { line, dir, at } = street.place;
    if (lives.includes(life) && world.owns(life, middle(life, line, dir, at)))
      return !world.closes(life);
    for (const other of lives) {
      const road = findRoad(other, fence);
      if (!road || !world.owns(other, road)) continue;
      const along = road.along / other.perMeter,
        length = other.lineLength(road.line) / other.perMeter;
      street.place = {
        ...{ life: other, line: road.line, dir: road.sign },
        at: road.sign === 1 ? along : length - along,
      };
      return !world.closes(other);
    }
    return false;
  }

  /** Whoever lives nearby comes out to look. */
  gather(life: TileLife, places: readonly Point[], sight: Point, seed: number): Gathering {
    const { outings } = this.world,
      call: Call = outings.callOut(life, places[0]!);
    const out: OutingState[] = [];
    let over = false;
    const send = () => {
      const { doors } = call;
      if (!doors || out.length || over) return;
      for (const [k, to] of places.entries()) {
        const door = doors[k % Math.max(1, doors.length)];
        if (!door || !(call.leadsTo?.(to) ?? true)) continue;
        out.push(
          outings.send({
            ...{ life, seed: seed + k, from: door, pace: 1.1, who: 'neighbor', looks: [{}] },
            stops: [{ to, facing: sight, pace: 1.2 + 0.4 * sample(seed, k, 12), stay: Infinity }],
          }),
        );
      }
      if (!out.length) over = true;
    };
    return {
      step: send,
      there: () =>
        out.flatMap((how) => {
          const who = how.state === 'there' && !how.held && outings.whoIs(how);
          return who ? [who.person] : [];
        }),
      leave: () => {
        over = true;
        for (const how of out) if (how.state === 'there') outings.onward(how); else outings.recall(how); // prettier-ignore
      },
    };
  }

  // What there is to see -------------------------------------------------------------------------

  /** What can be seen of it on a vehicle that is in the traffic. */
  dress(m: Mover, agent: VisibleAgent, clock: number) {
    if (m.vehicle === 'towtruck') agent.beacon = beaconOf('towtruck', m.routing?.seed ?? 0, clock);
    const car = this.marked.get(m);
    car?.dress(agent);
  }
  /**
   * Adds whoever and whatever is to be seen of it. They are few, and all are shown however many others
   * there are: the traffic goes round them in any case.
   */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    clock: number,
    present: (owner: Mover, agent: VisibleAgent) => VisibleAgent,
  ): ReadonlyMap<object, VisibleAgent> {
    const shown = new Map<object, VisibleAgent>(),
      { scene } = this;
    if (!scene || bandVisibility(LIFE_ZOOM.vehicle, zoom) < 1) return shown;
    for (const { owner, agent } of scene.agents(clock, zoom >= LIFE_ZOOM.person.min)) {
      if (!near(agent, bounds)) continue;
      const one = agent.kind === 'vehicle' ? present(owner as Mover, agent) : agent;
      if (agent.kind === 'vehicle') scene.seen(owner as Mover, one.inspectionId ?? one.drawSeed);
      shown.set(owner, one);
      admitted.push(one);
    }
    return shown;
  }
  /** Has them say and show what they have to: `agentOf` anyone who is to be seen. */
  speak(agentOf: (owner: object) => VisibleAgent | undefined, lines: Lines, emoji: boolean) {
    if (this.scene) sayAll(this.scene.bubbles, agentOf, lines, emoji);
  }

  /** A click on one of the vehicles: whoever belongs to it has something to say to that. */
  tapped(owner: object): TapReply | undefined {
    const mood = this.scene?.poked(owner);
    return mood && { mood, temper: 0 };
  }

  /** It is as if none had been: another one comes later. */
  clear() {
    this.giveUp();
    this.unjam();
    this.passersby?.clear();
    this.passersby = undefined;
    if (!this.scene) {
      this.due = undefined;
      return;
    }
    const { scene } = this;
    this.scene = undefined;
    scene.clear();
    this.over();
  }
}

/** Whether one of them may be in the picture. */
export function near({ lng, lat }: VisibleAgent, bounds: LngLatBounds | undefined): boolean {
  const [west, south, east, north] = bounds ?? [-180, -90, 180, 90],
    margin = 12 / METERS_PER_DEGREE;
  return lng >= west - margin && lng <= east + margin && lat >= south - margin && lat <= north + margin; // prettier-ignore
}
/** What people say about it, by what has just happened. */
export type Lines = ReadonlyMap<DialogueWork, readonly DialogueChoice[]>;
/** Gives those who can be seen the bubbles they have, the latest first. */
export function sayAll(
  bubbles: ReadonlyMap<object, Bubble>,
  agentOf: (owner: object) => VisibleAgent | undefined,
  lines: Lines,
  emoji: boolean,
) {
  let [says, moods]: [number, number] = [ACCIDENT.says, ACCIDENT.moods];
  for (const [owner, bubble] of [...bubbles].reverse()) {
    const agent = agentOf(owner);
    if (!agent || agent.speech || agent.emoji?.poke) continue;
    const line = bubble.says && says > 0 ? lineOf(bubble, lines) : undefined;
    if (line) {
      agent.speech = { id: bubble.id, exchangeId: line, line: 0 };
      delete agent.emoji;
      says--;
    } else if (emoji && moods > 0) {
      const subject = agent.kind === 'vehicle' ? 'driver' : 'person';
      agent.emoji = {
        ...{ id: bubble.id, subject, mood: bubble.mood, event: true },
        ...(WORDLESS.has(bubble.mood) && { wordless: true }),
      };
      moods--;
    }
  }
}

const nameOf = ([lng, lat]: readonly [number, number]) =>
  `${Math.round(lng * 2e4)}/${Math.round(lat * 2e4)}`;
function lineOf({ id, says }: Bubble, lines: Lines): string | undefined {
  const all = lines.get(says!) ?? [];
  return all[Math.floor(sample(hashString(id), 0, 13) * all.length)]?.id;
}
