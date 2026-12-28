import type { Mover, VisibleAgent } from '../simulate';
import { Errand, label, reversing } from './errand';
import { backedIn, type LotState, type Spot, type Way } from './lot-state';
import { Maneuver } from './maneuver';
import type { Seeking } from './seeking';
import { smooth, trackBetween } from './turns';
import type { LotCar } from './types';
import type { Yard } from './yard';

/** Seconds. */
const GOES = {
  /** From the doors shutting to the first move. */
  starts: 1.8,
  /** Whoever wants to back out for longer than this is let out by the traffic, which waits so long. */
  patience: 5,
  lets: 10,
  /** Whoever still can't, because people stand there, stays, and nobody tries it again for a while. */
  gives: 30,
  stays: 240,
  /** It waits this long for one who wants the bay to come up to it. */
  taker: 18,
  /** So long before they are at their car others see them come, and how often one is looked for. */
  seen: 20,
  asks: 2,
  /** From the last of the reversing to driving off. */
  settles: 0.5,
} as const;
/** One that leaves its bay. */
export class Going extends Errand {
  private turn: Maneuver | undefined;
  private mover: Mover | undefined;
  private at: number;
  /** How long it has wanted to back out. */
  private tried = 0;
  private aboard = false;
  private settled = 0;
  private way: Way | undefined;
  /** Who stops for the bay, and drives into it afterwards. */
  taker: Seeking | undefined;
  private asks: number;
  constructor(
    yard: Yard,
    lot: LotState,
    readonly spot: Spot,
    readonly car: LotCar,
    fetched: boolean,
  ) {
    super(yard, lot);
    this.at = yard.clock;
    spot.kept = this;
    const { door } = lot.lot,
      { x, y } = spot.bay;
    const walk = door && !fetched ? Math.hypot(door.x - x, door.y - y) / lot.perMeter : 0;
    this.asks = this.at + walk - GOES.seen;
    if (fetched) this.board();
    else yard.people.fetch(yard.life, lot.lot, car);
  }
  get owner() {
    return this.mover ?? this.car;
  }
  /** Which way along its street it would leave, if it is up to whoever waits for the bay. */
  leaves(dir: 1 | -1): boolean {
    return this.lot.open(this.spot, { dir, tail: backedIn(this.spot.bay, this.car) }, true);
  }
  private board() {
    this.aboard = true;
    this.at = this.yard.clock;
    this.yard.doors(this.car);
  }

  step(dt: number) {
    const { yard } = this,
      { life } = yard;
    if (this.mover) return this.drive(this.mover, dt);
    if (!life.parked.includes(this.car)) return this.close();
    // Whoever looks for a bay sees them come back to their car.
    if (!this.taker && yard.clock > this.asks) {
      this.asks = yard.clock + GOES.asks;
      this.taker = yard.offer(this);
    }
    if (!this.aboard) {
      if (yard.people.aboard(this.car)) this.board();
      return;
    }
    const waited = yard.clock - this.at;
    if (waited < GOES.starts) return;
    if (this.taker && !this.taker.stands && waited < GOES.taker) return;
    // It keeps still for whoever looks at it, and the traffic doesn't wait for that.
    if (yard.world.held(this.car)) return yard.streets.letOff(this);
    if ((this.tried += dt) > GOES.gives) {
      this.spot.stays = yard.clock + GOES.stays;
      return this.close();
    }
    const pressing = this.tried > GOES.patience && this.tried < GOES.patience + GOES.lets;
    if (!pressing) yard.streets.letOff(this);
    this.begin(pressing);
  }

  private begin(pressing: boolean) {
    const { yard, spot, car, lot } = this,
      { life } = yard;
    const { bay } = spot;
    const tail = backedIn(bay, car);
    const ways = lot.out(spot).filter((way) => lot.open(spot, way, true));
    // Whoever waits for the bay stands behind it as it drives off.
    const first = this.taker?.claim?.dir ?? yard.routes.outward(lot, spot, ways);
    ways.sort((a, b) => Number(b.dir === first) - Number(a.dir === first));
    for (const way of ways) {
      const gate = lot.gate(spot, way, true);
      const lane = yard.routes.lane(bay.line, way.dir, gate);
      const track = trackBetween(
        tail ? { ...lane, hx: -lane.hx, hy: -lane.hy } : lane,
        bay,
        life.perMeter,
        true,
      );
      if (!track) continue;
      if (!yard.streets.clear(car, track, tail, true, bay, way)) {
        if (pressing) yard.streets.keepOff(this, bay.line, gate, bay.along / life.perMeter);
        continue;
      }
      const mover = yard.drivers.driver(
        car,
        { line: bay.line, dir: way.dir, along: gate },
        spot.seed,
      );
      if (!mover) continue;
      mover.offRoad = { x: car.x, y: car.y, hx: car.hx, hy: car.hy };
      this.way = way;
      this.mover = mover;
      yard.streets.letOff(this);
      this.turn = new Maneuver(yard, mover, track, { back: tail, out: true, bay });
      lot.clear(spot);
      yard.drivers.putOut(car, mover);
      yard.rekey(this, car, mover);
      return;
    }
  }

  private drive(m: Mover, dt: number) {
    const { yard } = this,
      { life } = yard,
      turn = this.turn!;
    if (yard.drivers.gone(m)) return this.end();
    if (!yard.world.free(life, m)) return;
    yard.people.guide(
      life,
      this.lot.lot,
      m,
      m.offRoad!,
      turn.reverses ? 'backs' : 'turns',
      this.spot.bay,
    );
    const there = turn.step(dt);
    // Where its lane is depends on where it goes next, which it may only decide on the way.
    const lane = life.pose({ ...m, offRoad: undefined }, undefined, m),
      planned = turn.start();
    const on = smooth(turn.done),
      pose = turn.pose();
    const hx = pose.hx + (lane.hx - planned.hx) * on,
      hy = pose.hy + (lane.hy - planned.hy) * on;
    const norm = Math.hypot(hx, hy) || 1;
    m.offRoad = {
      x: pose.x + (lane.x - planned.x) * on,
      y: pose.y + (lane.y - planned.y) * on,
      hx: hx / norm,
      hy: hy / norm,
    };
    if (!there) return;
    if (turn.returns) return this.stay(m);
    if (turn.reverses && (this.settled += dt) < GOES.settles) return;
    m.v = turn.reverses ? 0 : turn.v * life.perMeter;
    this.leave(m);
  }

  /** Somebody kept it from getting out: it is back in its bay, and stays there for a while. */
  private stay(m: Mover) {
    const { yard, lot, spot, car } = this;
    lot.place(spot, car);
    yard.drivers.takeIn(m, car);
    spot.stays = yard.clock + GOES.stays;
    this.close();
  }
  private leave(m: Mover) {
    m.offRoad = undefined;
    const { taker } = this;
    this.close();
    this.yard.routes.leadOut(m, this.lot);
    taker?.take(this.spot);
  }
  private close() {
    this.over = true;
    this.turn?.end();
    this.yard.streets.letOff(this);
    if (this.spot.kept === this) delete this.spot.kept;
    if (this.taker) this.taker.claim = undefined;
    this.taker = undefined;
  }
  end() {
    if (this.mover?.offRoad) this.leave(this.mover);
    else this.close();
  }

  dress(agent: VisibleAgent) {
    const { turn, car, spot } = this;
    if (!turn) {
      if (!this.aboard || this.yard.clock - this.at < GOES.starts / 2) return;
      this.show(agent, undefined, label(car.vehicle, 'about to leave its parking spot'));
      const lamps = backedIn(spot.bay, car) ? undefined : reversing(agent);
      if (lamps) agent.lamps = lamps;
      return;
    }
    this.lamps(agent, turn);
    this.show(
      agent,
      turn.reverses ? 'backs' : 'turns',
      label(
        car.vehicle,
        turn.returns
          ? 'making way'
          : turn.reverses
            ? 'backing out'
            : 'pulling out of its parking spot',
      ),
    );
  }
}
