/**
 * All the road accidents there are: the one that comes about by itself now and then (life/crash.ts),
 * and those a visitor calls to a street with a click (life/crash-called.ts, life/orders.ts).
 */
import { bandVisibility, type RuntimeAccidents } from '@atlas/shared';
import { LIFE_ZOOM } from './config';
import { ACCIDENT, Crash, near, sayAll, type CrashWorld, type Lines } from './crash';
import { CalledScene, type CalledWorld } from './crash-called';
import { CrashPair, type Hold, type PairWorld } from './crash-pair';
import { seekPlace, type PlacesWorld } from './crash-places';
import { EMPTY_PEDESTRIANS, type PedestrianView } from './pedestrians';
import type { LngLatBounds } from './procession';
import { hashString } from './random';
import type { LifeEnv, Mover, TileLife, VisibleAgent } from './simulate';
import type { TapReply } from './tap';

export const CALLS = {
  /** So many a visitor can have at a time: each of them brings the police and a tow truck. */
  most: 3,
  /** One such accident is so far from the next, m. */
  apart: 45,
  /**
   * It is over once it has been so far out of the view, m, for so long, s: before those who came to
   * help would be gone from there (service-vehicles.ts `SERVICE.gone`).
   */
  far: 95,
  lost: 12,
} as const;
type LngLat = readonly [number, number];
/** One that was called: two on their way, or what happened then. */
type Called = {
  id: string;
  at: LngLat;
  pair?: CrashPair | undefined;
  scene?: CalledScene | undefined;
  away: number;
};
export type CrashesWorld = CrashWorld & Omit<CalledWorld, 'gather'> & PairWorld & PlacesWorld;
/**
 * What a visitor is told: it comes (`slow`: whoever has it has to come by first), there is no street,
 * or there are too many already.
 */
export type CallAnswer = { id: string; at: LngLat; slow?: true } | 'none' | 'full';

export class Crashes {
  private readonly own: Crash;
  private called: Called[] = [];
  private count = 0;
  private readonly hold: Hold = { paces: new Map(), rams: new Map() };
  /** What has been in one and drives on, for as long as it is around. */
  private readonly marked = new WeakMap<Mover, CalledScene['cars'][number]>();

  constructor(
    /** Without it none comes about by itself. */
    config: RuntimeAccidents | undefined,
    private readonly world: CrashesWorld,
  ) {
    // None comes about by itself beside one that was called.
    this.own = new Crash(config ?? { every: [1e6, 1e6] }, {
      ...world,
      busy: () => world.busy() || this.called.length > 0,
    });
  }

  /** The one that came about by itself. */
  get scene() {
    return this.own.scene;
  }
  /** Whether there is anything to be seen or said of any of them. */
  get any() {
    return !!this.own.scene || this.called.some(({ scene }) => scene);
  }
  /** How fast those may drive that take part in one, m/s; and who runs into whom. */
  get paces(): ReadonlyMap<Mover, number> {
    return this.hold.paces;
  }
  get rams(): ReadonlyMap<Mover, Mover> {
    return this.hold.rams;
  }
  /** Has the one that comes about by itself do so as soon as there is a street for it. */
  soon() {
    this.own.soon();
  }
  has(m: Mover): boolean {
    return (
      this.own.has(m) ||
      this.hold.paces.has(m) ||
      this.called.some(({ scene, pair }) => scene?.has(m) || pair?.lead?.mover === m)
    );
  }

  /** Has one come about where somebody clicked on a street, or right beside it: it takes some steps to find where. */
  *call(at: LngLat): Generator<void, CallAnswer> {
    if (this.called.length >= CALLS.most) return 'full';
    const place = yield* seekPlace(this.world, at);
    if (!place) return 'none';
    const there = place.stop.at;
    if (this.called.length >= CALLS.most) return 'full';
    if (this.called.some((one) => metres(one.at, there) < CALLS.apart)) return 'full';
    const id = `called/${this.count++}`,
      seed = hashString(`${id}/${there[0].toFixed(5)}/${there[1].toFixed(5)}`);
    const pair = new CrashPair(this.world, this.hold, id, place, seed);
    this.called.push({ id, at: there, pair, away: 0 });
    return { id, at: there, ...(!place.gates && { slow: true as const }) };
  }
  step(
    dt: number,
    env: Pick<LifeEnv, 'today' | 'ahead'>,
    zoom: number = ACCIDENT.zoom,
    /** Whoever is on foot in a tile just now. */
    people: (life: TileLife) => PedestrianView = () => EMPTY_PEDESTRIANS,
  ) {
    this.own.step(dt, env, zoom);
    if (!this.called.length) return;
    if (env.today === undefined) return this.clearCalled();
    this.called = this.called.filter((one) => {
      if (this.goesOn(one, dt, people)) return true;
      one.pair?.clear();
      one.scene?.clear();
      return false;
    });
  }
  private goesOn(one: Called, dt: number, people: (life: TileLife) => PedestrianView): boolean {
    one.away = this.sees(one.at) ? 0 : one.away + dt;
    if (one.away > CALLS.lost) return false;
    if (one.scene) {
      const { scene } = one,
        cars = [...scene.cars],
        on = scene.step(dt, people);
      for (const car of cars) if (!scene.cars.includes(car)) this.marked.set(car.mover, car);
      return on;
    }
    const what = one.pair!.step(dt, people);
    if (what === 'none') return false;
    if (!what) return true;
    one.pair!.parts(what.rear);
    one.pair = undefined;
    one.at = what.street.at({ along: 0, right: 0 });
    const { world } = this;
    one.scene = new CalledScene(
      { ...world, gather: (...who) => this.own.gather(...who) },
      this.hold,
      one.id,
      what,
      hashString(one.id),
    );
    return true;
  }
  private sees([lng, lat]: LngLat): boolean {
    const view = this.world.view();
    if (!view) return true;
    const [w, s, e, n] = view.bounds,
      margin = CALLS.far / 111_320;
    return lng > w - margin && lng < e + margin && lat > s - margin && lat < n + margin;
  }

  // What there is to see -------------------------------------------------------------------------

  dress(m: Mover, agent: VisibleAgent, clock: number) {
    this.own.dress(m, agent, clock);
    this.marked.get(m)?.dress(agent);
    if (this.hold.rams.has(m)) agent.lamps = { kind: 'brake' };
    for (const { scene } of this.called) scene?.dress(m, agent, clock);
  }
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    clock: number,
    present: (owner: Mover, agent: VisibleAgent) => VisibleAgent,
  ): ReadonlyMap<object, VisibleAgent> {
    const shown = new Map(this.own.show(admitted, zoom, bounds, clock, present));
    if (bandVisibility(LIFE_ZOOM.vehicle, zoom) < 1) return shown;
    const seen = (owner: object, agent: VisibleAgent) => {
      if (!near(agent, bounds)) return;
      const one = agent.kind === 'vehicle' ? present(owner as Mover, agent) : agent;
      shown.set(owner, one);
      admitted.push(one);
      return one;
    };
    for (const { scene, pair } of this.called) {
      for (const { owner, agent } of scene?.agents(zoom >= LIFE_ZOOM.person.min, clock) ?? []) {
        const one = seen(owner, agent);
        if (one?.kind === 'vehicle') scene!.seen(owner as Mover, one.inspectionId ?? one.drawSeed);
      }
      for (const car of pair?.cars ?? []) seen(car.mover, car.agent(pair!.street, clock));
    }
    return shown;
  }
  speak(agentOf: (owner: object) => VisibleAgent | undefined, lines: Lines, emoji: boolean) {
    this.own.speak(agentOf, lines, emoji);
    for (const { scene } of this.called) if (scene) sayAll(scene.bubbles, agentOf, lines, emoji);
  }
  tapped(owner: object): TapReply | undefined {
    for (const { scene } of this.called) {
      const mood = scene?.poked(owner);
      if (mood) return { mood, temper: 0 };
    }
    return this.own.tapped(owner);
  }

  private clearCalled() {
    for (const { pair, scene } of this.called) {
      pair?.clear();
      scene?.clear();
    }
    this.called = [];
    this.hold.paces.clear();
    this.hold.rams.clear();
  }
  clear() {
    this.own.clear();
    this.clearCalled();
  }
}

const metres = (a: LngLat, b: LngLat) =>
  111_320 * Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]);
