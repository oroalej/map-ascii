/**
 * What a visitor sets off in the streets with a click (SPEC.md §4 "Set off"): an accident, a road
 * repair, a train, a garbage truck or a vendor. The main thread sends each `Order` along with every step until
 * the simulation has answered it (`VisitorActs.orders`); what comes of it is up to those who do it.
 */
import { CalledRepairs } from './called-repairs';
import { CalledVendors } from './called-vendors';
import { Crashes } from './crashes';
import { GarbageRound, type CalledTruck } from './garbage-round';
import type { LngLatBounds } from './procession';
import type { LetOutKind } from './crowds/let-out';
import type { LifeEnv, VisibleAgent } from './simulate';
import { callTrain } from './world/arrivals';
import type { LifeWorld } from './world/life-world';
import { crashWorld } from './world/works';

export const ORDER_KINDS = [
  'accident',
  'repair',
  'train',
  'garbage',
  'letout',
  'vendor',
  'kites',
] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];
type LngLat = readonly [number, number];
export type Order = {
  /** New for every one. */
  id: number;
  kind: OrderKind;
  /** Where somebody clicked, [lng, lat]; or about where the school or the church is that lets `out`. */
  at: LngLat;
  out?: LetOutKind;
};
/**
 * What comes of it: it `comes`, to `at`, the nearest place where it can, or later on (`slow`); there
 * is `none` such place; or as many are there already as there may be (`full`). One that is `followed`
 * may yet go elsewhere, until it is `here`, or `lost` on its way.
 */
export type OrderReceipt = {
  id: number;
  state: 'comes' | 'slow' | 'none' | 'full' | 'here' | 'lost';
  at?: LngLat;
  followed?: true;
};

/** So many garbage trucks a visitor can have at a time. */
const MOST_TRUCKS = 2;

type Comes = { at: LngLat; slow?: true; how?: CalledTruck['how'] };
/** It says what comes of it once there is something to say. */
type Waiting = () => Comes | 'none' | 'full' | undefined;

export class Orders {
  private readonly answers = new Map<number, OrderReceipt>();
  /** Those that it takes a moment to find out about, or that are followed on their way. */
  private readonly waiting = new Map<number, Waiting>();
  private repairs?: CalledRepairs;
  private trucks: GarbageRound[] = [];
  private vendors?: CalledVendors;
  /** The answers to those that are still sent. */
  receipts: readonly OrderReceipt[] = [];

  constructor(private readonly world: LifeWorld) {}

  /** What has been laid by the crews that were called. */
  get patches(): readonly number[] {
    return this.repairs?.patches ?? [];
  }

  /** Whoever sends no more has had an answer. */
  take(orders: readonly Order[] | undefined, env: LifeEnv) {
    if (!orders?.length) {
      if (this.receipts.length) this.receipts = [];
      this.answers.clear();
      this.waiting.clear();
      return;
    }
    for (const order of orders)
      if (!this.answers.has(order.id) && !this.waiting.has(order.id)) {
        const answer = env.today === undefined ? 'none' : this.begin(order, env);
        if (typeof answer === 'function') this.waiting.set(order.id, answer);
        else this.answers.set(order.id, receiptOf(order.id, answer));
      }
    for (const [id, one] of this.waiting) {
      const answer = one();
      if (!answer) continue;
      if (typeof answer === 'string' || answer.how !== 'comes') this.waiting.delete(id);
      this.answers.set(id, receiptOf(id, answer));
    }
    for (const answers of [this.answers, this.waiting])
      for (const id of answers.keys())
        if (!orders.some((order) => order.id === id)) answers.delete(id);
    this.receipts = [...this.answers.values()];
  }
  private begin({ id, kind, at, out }: Order, env: LifeEnv): Comes | 'none' | 'full' | Waiting {
    const { world } = this;
    if (kind === 'accident') {
      const looks = (world.crash ??= new Crashes(undefined, crashWorld(world))).call(at);
      return () => {
        const { done, value } = looks.next();
        return done ? value : undefined;
      };
    }
    if (kind === 'repair') return (this.repairs ??= new CalledRepairs(world)).call(at);
    if (kind === 'train') {
      const called = callTrain(world, at);
      if (!called) return 'none';
      const { train, at: there } = called;
      return () => {
        const { answer } = train;
        if (!answer || answer === 'none') return answer;
        return { at: there, ...(answer === 'slow' && { slow: true as const }) };
      };
    }
    if (kind === 'letout') {
      const leaving = out && world.crowds?.letOut(out, at);
      if (!leaving) return 'none';
      return () => {
        const { gate, none } = leaving(),
          there = gate && world.crowds?.placeOf(gate);
        return there ? { at: there } : none ? 'none' : undefined;
      };
    }
    if (kind === 'vendor')
      return (this.vendors ??= new CalledVendors(world)).call(at, id, {
        ...env,
        wet: env.rain > 0,
      });
    if (kind === 'kites') return world.kites.call([...at], id);
    if (this.trucks.length >= MOST_TRUCKS) return 'full';
    const truck = new GarbageRound(undefined, world, { id: `called/${id}`, at });
    this.trucks.push(truck);
    return () => truck.answer;
  }

  step(dt: number, env: Pick<LifeEnv, 'today' | 'minutes'>) {
    if (env.today === undefined) return this.clear(true);
    this.repairs?.step(dt);
    this.vendors?.step(dt);
    if (!this.trucks.length) return;
    for (const truck of this.trucks) truck.step(dt, env);
    this.trucks = this.trucks.filter(({ closed }) => !closed);
  }
  show(admitted: VisibleAgent[], zoom: number, bounds: LngLatBounds | undefined) {
    this.repairs?.show(admitted, zoom, bounds);
    for (const truck of this.trucks) truck.show(admitted, zoom);
  }
  /** Nobody is at it any more. What was laid stays, unless they look at another year. */
  clear(all = false) {
    this.repairs?.clear(all);
    this.vendors?.clear();
    for (const truck of this.trucks) truck.clear();
    this.trucks = [];
    this.world.calledTrains = [];
    // Whoever still asks after one of them is told that nothing comes of it any more.
    for (const id of this.waiting.keys()) this.answers.set(id, { id, state: 'lost' });
    this.waiting.clear();
  }
}

const receiptOf = (id: number, answer: Comes | 'none' | 'full'): OrderReceipt =>
  typeof answer === 'string'
    ? { id, state: answer }
    : {
        ...{ id, state: answer.how ?? (answer.slow ? 'slow' : 'comes'), at: answer.at },
        ...(answer.how === 'comes' && { followed: true as const }),
      };
