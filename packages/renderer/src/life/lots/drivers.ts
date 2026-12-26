/** Who drives: vehicles that leave the streets for a lot, and those that take to them from there. */
import { MAX_TILE_AGENTS } from '../config';
import { inTile } from '../geometry';
import { hashString, sample } from '../random';
import type { Mover, TileLife } from '../simulate';
import { VEHICLES } from '../vehicles';
import type { LotState } from './lot-state';
import { dirOf, type LotPlace, type LotRoutes } from './routes';
import type { LotStreets } from './streets';
import type { LotCar, LotWorld } from './types';
import type { LotView } from './view';

export const DRIVERS = {
  /** They come from this far, m along the streets, and not again for so long, s. */
  reach: 380,
  again: 120,
  /** So many are asked at a time, and one in so many motorcycles that come by wants to park. */
  asked: 8,
  riders: 0.2,
  /** On the streets they go as fast as this, m/s, each at their own pace. */
  speed: [5, 8.5],
  /** They come up and go away so far out of view, m; farther than `moves` nothing moves. */
  unseen: 25,
  moves: 90,
  /** There may be this many more or fewer on the streets than there were, and one for so many bays. */
  extra: 3,
  per: 30,
  /** The nearest places come first, give or take this, m. */
  mixed: 150,
} as const;
const SEED = hashString('parking-lots/drivers');
type Craft = Pick<LotCar, 'vehicle' | 'paint' | 'livery'>;

export class LotDrivers {
  /** Vehicles the streets gave the lots, less those they got. */
  private given = 0;
  private readonly most: number;
  private serial = 0;

  constructor(
    private readonly life: TileLife,
    private readonly world: LotWorld,
    private readonly view: LotView,
    private readonly routes: LotRoutes,
    private readonly streets: LotStreets,
    private readonly goesOnAs: (from: object, to: object) => void,
    bays: number,
    /** Those who left a lot, and when: any tile's, as they drive on into the next. */
    private readonly left: WeakMap<Mover, number>,
  ) {
    this.most = DRIVERS.extra + Math.floor(bays / DRIVERS.per);
  }

  /** Whether one left the streets, or drives where or at an hour that nobody sees it any more. */
  gone(m: Mover): boolean {
    const { life, world } = this;
    return (
      !life.movers.includes(m) || !world.shown(life, m) || !this.view.has(m, DRIVERS.moves + 20)
    );
  }

  /** A few of those on the streets about a lot who could want to park there, in no order. */
  *about(lot: LotState, busy: (m: Mover) => boolean, cars = false): Generator<Mover> {
    const { life, world } = this,
      { middle } = lot.lot;
    const reach = 0.8 * DRIVERS.reach * life.perMeter,
      since = world.clock() - DRIVERS.again;
    const near = life.movers.filter(
      (m) =>
        (m.vehicle === 'car' ||
          (!cars &&
            m.vehicle === 'motorcycle' &&
            sample(m.routing?.seed ?? 0, 1, SEED) < DRIVERS.riders)) &&
        Math.abs(m.x - middle.x) < reach &&
        Math.abs(m.y - middle.y) < reach &&
        this.view.has(m, DRIVERS.moves) &&
        (m.waiting ?? 0) < 1 &&
        !(this.left.get(m)! > since) &&
        this.ordinary(m, busy),
    );
    for (let left = DRIVERS.asked; near.length && left > 0; left--)
      yield near.splice(Math.floor(lot.rng() * near.length), 1)[0]!;
  }
  private ordinary(m: Mover, busy: (m: Mover) => boolean) {
    const { life, world } = this;
    return (
      !m.emergency &&
      !m.offRoad &&
      !m.maneuver &&
      !busy(m) &&
      world.shown(life, m) &&
      world.free(life, m) &&
      life.scenes.transferable(m)
    );
  }

  /** Whoever drives a car on a street, if there is room for one more. */
  driver(
    { vehicle, paint, livery }: Craft,
    { line, dir, along }: LotPlace,
    seed = 0,
  ): Mover | undefined {
    const { life, world } = this;
    if (life.population >= MAX_TILE_AGENTS) return;
    const { perMeter } = life;
    const own = hashString(`${seed}/${++this.serial}`);
    const of = (what: number) => sample(own, what, SEED);
    const [slow, fast] = DRIVERS.speed;
    const speed = (slow + (fast - slow) * of(3)) * VEHICLES[vehicle].speed;
    const m = life.placeSeed(
      {
        ...{ kind: 'vehicle', line, from: 0, dir, d: 0, speed: speed * perMeter },
        ...{ vehicle, paint, livery, lane: Math.cbrt(of(4)), pause: 0 },
        ...{ rank: of(5) * (world.levels()?.vehicle ?? 1), x: 0, y: 0, hx: 1, hy: 0 },
        routing: { seed: own, turns: 0 },
      },
      along * perMeter,
    );
    if (!m || !inTile(m) || !world.owns(life, m)) return;
    // Where fewer are shown than there are, this one is among them.
    if (!world.shown(life, m)) m.rank = 0;
    return life.junctionIndex.canSpawnVehicle(m) ? m : undefined;
  }

  /** A car that was on its way already before anyone looked, if there is room for it. */
  drives(lot: LotState, place: LotPlace): Mover | undefined {
    const { life, streets } = this;
    if (place.along < 2 || place.along > life.lineLength(place.line) / life.perMeter - 2) return;
    const m = this.driver(aCar(lot.rng()), place);
    if (!m || !streets.guard?.(life, m, m)) return;
    life.movers.push(m);
    this.given--;
    return m;
  }

  /** Takes a vehicle out of the traffic for one that is parked. */
  takeIn(m: Mover, car: LotCar) {
    this.world.takeOff(this.life, m);
    this.streets.guard?.remove(m);
    this.goesOnAs(m, car);
    this.given++;
  }
  /** Puts it there in place of a parked one. */
  putOut(car: LotCar, m: Mover) {
    const { life } = this,
      { guard } = this.streets;
    life.movers.push(m);
    guard?.remove(car);
    guard?.(life, m, m);
    this.goesOnAs(car, m);
    this.leaves(m);
    this.given--;
  }
  /** It has had enough of the lots for a while. */
  leaves(m: Mover) {
    this.left.set(m, this.world.clock());
  }

  /**
   * For cars that stay at a lot others turn up out of view, and of those that are too many one is gone,
   * so that the streets are as busy as ever.
   */
  even(lots: readonly LotState[], busy: (m: Mover) => boolean) {
    const { life, world, view } = this;
    if (view.all) return;
    if (this.given > 1) {
      this.call(lots[Math.floor(lots[0]!.rng() * lots.length)]!);
      return;
    }
    if (this.given >= -this.most) return;
    const surplus = life.movers.find(
      (m) =>
        (m.vehicle === 'car' || m.vehicle === 'motorcycle') &&
        !view.has(m, DRIVERS.unseen) &&
        this.ordinary(m, busy),
    );
    if (!surplus) return;
    world.takeOff(life, surplus);
    this.given++;
  }

  /** Somebody new sets out for a lot, on a street out of view that leads there. Whether anyone does. */
  call(lot: LotState): boolean {
    if (this.given <= -this.most) return false;
    const { life, routes, view } = this,
      { perMeter } = life;
    const serial = ++this.serial;
    const own = (what: number) => sample(SEED, serial, what);
    const places = routes.roads
      .leading(lot, DRIVERS.reach)
      .flatMap(({ code, metres }, i) => {
        const line = code >> 1;
        if (life.geo.navigationOnly?.[line]) return [];
        const on = own(2 * i + 1) * life.lineLength(line),
          at = life.pointAt(line, on);
        if (!view.has(at, DRIVERS.moves) || view.has(at, DRIVERS.unseen)) return [];
        const order = metres + DRIVERS.mixed * own(2 * i + 2);
        return [{ line, dir: dirOf(code), along: on / perMeter, order }];
      })
      .sort((a, b) => a.order - b.order);
    const car = aCar(own(0));
    for (const place of places.slice(0, 4)) {
      const mover = this.driver(car, place, serial);
      const way = mover && routes.toward(lot, mover);
      if (!way) continue;
      life.scenes.takeRoad(mover, way);
      life.pending.push({ mover, at: life.elapsed });
      this.given--;
      return true;
    }
    return false;
  }
}

const aCar = (chance: number): Craft => {
  const { paints } = VEHICLES.car;
  return { vehicle: 'car', paint: paints[Math.floor(chance * paints.length)]! };
};
