import { approach, stopBefore, type MotionLimit } from '../motion';
import type { Mover, VisibleAgent } from '../simulate';
import { easeTo, Errand, label, PACE } from './errand';
import { poseIn, SHUTS, type LotState, type Spot, type Way } from './lot-state';
import { Maneuver } from './maneuver';
import { trackBetween } from './turns';
import type { LotCar, Pose } from './types';
import type { Yard } from './yard';

/** Metres and seconds. */
const COMES = {
  /** It blinks from this far on, and from here on looks whether it can turn right away. */
  signals: 22,
  looks: 7,
  /** Whoever is in its way longer than this has it drive on. */
  patience: 12,
  /** It is no longer on its way after this. */
  lasts: 180,
} as const;
/** One on its way from the street into a bay. */
export class Coming extends Errand {
  override readonly comes = true;
  private turn: Maneuver | undefined;
  private readonly since: number;
  private ready = false;
  private stuck = 0;
  private look = 0;
  /** Whether it knew the way when it last looked, and was on the last stretch a moment ago. */
  private led = true;
  private near = false;
  private gate: number;
  constructor(
    yard: Yard,
    lot: LotState,
    readonly owner: Mover,
    private spot: Spot,
    private way: Way,
  ) {
    super(yard, lot);
    this.since = yard.clock;
    this.gate = lot.gate(spot, way);
    spot.kept = this;
  }

  /** Metres to where it starts to turn, once it is on the street of its bay and that is ahead. */
  private left(): number | undefined {
    const m = this.owner,
      { dir } = this.way;
    if (m.line !== this.spot.bay.line || m.dir !== dir) return;
    const left = (this.gate - this.yard.streets.along(m)) * dir;
    return left < -0.4 ? undefined : left;
  }

  override get stops() {
    return this.left() !== undefined;
  }
  override limit(dt: number, brake: number, out: MotionLimit) {
    if (this.turn) return;
    const { perMeter } = this.yard.life;
    const left = this.left();
    if (left === undefined) return;
    const room = Math.max(0, left) * perMeter,
      ease = brake * PACE.ease;
    if (left < COMES.signals) easeTo(this.owner, PACE.seeks * perMeter, dt, brake, out);
    // One that backs in stops first, and so does one that finds somebody in its way.
    const rolls = this.ready && !this.way.tail;
    out.target = Math.min(
      out.target,
      rolls ? approach(room, PACE.turns * perMeter, ease) : stopBefore(room, 0, ease),
    );
    if (!rolls) out.cap = Math.min(out.cap, room / dt);
  }

  step(dt: number) {
    const { yard, owner: m } = this,
      { life } = yard;
    if (yard.drivers.gone(m)) return this.end();
    // Someone has a hand on it.
    if (!yard.world.free(life, m)) return;
    const { turn, spot } = this;
    if (turn) {
      yard.people.guide(
        life,
        this.lot.lot,
        m,
        m.offRoad!,
        turn.reverses ? 'backs' : 'turns',
        this.spot.bay,
      );
      const there = turn.step(dt);
      m.offRoad = turn.pose();
      if (!there) return;
      if (!turn.returns) return this.park();
      // Somebody kept it from getting in: it is back in its lane, and drives on.
      spot.shut = yard.clock + SHUTS;
      return this.drop();
    }
    if (yard.clock - this.since > COMES.lasts) return this.drop();
    const left = this.left(),
      { near } = this;
    this.near = left !== undefined;
    if (left === undefined) {
      this.ready = false;
      // Just past it another is closer than once round the block.
      if (near) return this.astray();
      if ((this.look -= dt) > 0) return;
      this.look = 2;
      const { bay } = this.spot;
      const to = { line: bay.line, dir: this.way.dir, along: this.gate };
      const led = yard.routes.lead(m, this.lot, to) !== undefined;
      if (!led) return this.led ? this.astray() : this.drop();
      this.led = true;
      return;
    }
    if (left > 5 && left < 14)
      this.gate = this.lot.gate(this.spot, this.way, false, life.offsetOf(m));
    if (left < COMES.signals) m.laneSignal = this.side();
    if (left > COMES.looks) return;
    this.ready = this.mayTurn();
    const v = (m.v ?? 0) / life.perMeter;
    if (left > Math.max(0.1, v * dt)) return;
    if (this.ready) this.begin(v);
    else if ((this.stuck += dt) > COMES.patience) {
      spot.shut = yard.clock + SHUTS;
      this.drop();
    }
  }

  private side() {
    return this.spot.bay.side * this.way.dir === 1 ? 'right' : 'left';
  }
  private track(from: Pose) {
    const turned = this.way.tail ? { ...from, hx: -from.hx, hy: -from.hy } : from;
    return trackBetween(turned, this.spot.bay, this.yard.life.perMeter);
  }
  private mayTurn(): boolean {
    const { yard, owner: m, spot, way } = this;
    if (m.maneuver || m.latYaw || spot.car) return false;
    const track = this.track(
      yard.routes.lane(spot.bay.line, way.dir, this.gate, yard.life.offsetOf(m)),
    );
    return !!track && yard.streets.clear(m, track, way.tail, false, spot.bay, way);
  }
  private begin(v: number) {
    const { yard, owner: m, spot, way } = this,
      { life } = yard;
    const from = { ...life.pose(m) };
    const track = this.track(from);
    if (!track) return this.astray();
    if (!yard.streets.stands(m, poseIn(spot.bay, way.tail))) {
      spot.shut = yard.clock + 20;
      return this.astray();
    }
    m.offRoad = from;
    this.turn = new Maneuver(yard, m, track, { back: way.tail, out: false, bay: spot.bay });
    this.turn.v = way.tail ? 0 : v;
  }

  /** The one it wanted is no longer to be had: another, or it drives on. */
  private astray() {
    const { yard, owner: m, lot } = this;
    const other = yard.routes.find(m, lot, 100);
    if (!other) return this.drop();
    delete this.spot.kept;
    this.spot = other.spot;
    this.way = other.way;
    this.gate = lot.gate(other.spot, other.way);
    this.spot.kept = this;
    this.look = this.stuck = 0;
    this.ready = this.led = this.near = false;
  }

  private park() {
    const { yard, owner: m, spot, way } = this,
      { life } = yard;
    this.close();
    const car: LotCar = {
      ...poseIn(spot.bay, way.tail),
      ...{ vehicle: m.vehicle!, paint: m.paint, livery: m.livery, lot: true },
    };
    this.lot.place(spot, car);
    yard.drivers.takeIn(m, car);
    yard.doors(car);
    yard.people.getOut(life, this.lot.lot, car);
  }
  private close() {
    this.over = true;
    this.turn?.end();
    if (this.spot.kept === this) delete this.spot.kept;
    if (this.owner.laneSignal) this.owner.laneSignal = undefined;
  }
  /** It drives on like anyone. */
  private drop() {
    this.close();
    if (this.owner.offRoad) this.owner.offRoad = undefined;
  }
  end() {
    if (this.turn && this.yard.life.movers.includes(this.owner)) this.park();
    else this.drop();
  }

  dress(agent: VisibleAgent) {
    const { turn, owner: m } = this;
    if (!turn) {
      const left = this.left();
      if (left !== undefined && left < COMES.signals)
        this.show(agent, undefined, label(m.vehicle, 'about to park'));
      return;
    }
    this.lamps(agent, turn);
    this.show(
      agent,
      turn.reverses ? 'backs' : 'turns',
      label(
        m.vehicle,
        turn.returns
          ? 'making way'
          : turn.reverses
            ? 'backing into a parking spot'
            : 'pulling into a parking spot',
      ),
    );
  }
}
