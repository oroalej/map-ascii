import { hazard } from '../lamps';
import { stopBefore, type MotionLimit } from '../motion';
import type { Mover, VisibleAgent } from '../simulate';
import { VEHICLES } from '../vehicles';
import { Coming } from './coming';
import { easeTo, Errand, label, PACE } from './errand';
import type { Going } from './going';
import type { LotState, Spot, Way } from './lot-state';
import type { LotPlace } from './routes';
import type { Yard } from './yard';

/** Metres and seconds. */
const SEEKS = {
  lasts: [90, 150],
  /** It is no longer on its way there after this. */
  comes: 180,
  /** After this it has had enough of going round. */
  lap: 38,
  /** How often it looks for a free bay, and how far along its way. */
  looks: 0.8,
  reach: 90,
  /** From the middle of one who waits to that of the bay, at least. */
  short: 10,
  /** Whoever has this many behind it, this close, goes on. */
  behind: { cars: 2, within: 15 },
  /** And whoever has waited this long. */
  waits: 60,
  /** One who had to go on doesn't stop again so soon. */
  rests: 25,
} as const;

/** One that goes round a full lot. */
export class Seeking extends Errand {
  private inside = false;
  private since: number;
  private until: number;
  private readonly seen = new Map<number, number>();
  private code = -1;
  private look = 0;
  private annoyed = false;
  private rested = 0;
  private waited = 0;
  /** Where it stops for somebody who leaves: metres along a street of the lot. */
  claim: (LotPlace & { going: Going }) | undefined;
  constructor(
    yard: Yard,
    lot: LotState,
    readonly owner: Mover,
    private readonly to: LotPlace,
  ) {
    super(yard, lot);
    this.since = yard.clock;
    this.until = SEEKS.lasts[0] + (SEEKS.lasts[1] - SEEKS.lasts[0]) * lot.rng();
  }

  /** The same driver in the next tile, where the lot goes on. */
  goesOnIn(yard: Yard, lot: LotState): Seeking {
    const next = new Seeking(yard, lot, this.owner, this.to);
    next.inside = true;
    next.since = this.since;
    next.until = this.until;
    next.annoyed = this.annoyed;
    return next;
  }
  /** Which street of the lot it was last on, by code. */
  get last() {
    return this.code;
  }

  /** Metres to where it stops, on the street it does. */
  private left(): number | undefined {
    const { claim, owner: m } = this;
    if (!claim || m.line !== claim.line || m.dir !== claim.dir) return;
    return (claim.along - this.yard.streets.along(m)) * m.dir;
  }
  override get stops() {
    return this.left() !== undefined;
  }
  get stands(): boolean {
    const left = this.left();
    return left !== undefined && left < 0.6 && (this.owner.v ?? 0) < 0.1 * this.yard.life.perMeter;
  }
  /** Whether it is on the lot, and no longer on its way there. */
  get goesRound(): boolean {
    return this.inside;
  }
  get roams(): boolean {
    return this.inside && !this.claim && this.yard.clock >= this.rested;
  }

  override limit(dt: number, brake: number, out: MotionLimit) {
    if (!this.inside) return;
    const { perMeter } = this.yard.life;
    easeTo(this.owner, PACE.seeks * perMeter, dt, brake, out);
    const left = this.left();
    if (left === undefined) return;
    const room = Math.max(0, left) * perMeter;
    out.target = Math.min(out.target, stopBefore(room, 0, brake * PACE.ease));
    out.cap = Math.min(out.cap, room / dt);
  }

  step(dt: number) {
    const { yard, lot, owner: m } = this,
      { life, clock } = yard;
    if (yard.drivers.gone(m)) {
      if (this.inside) yard.crosses(this);
      return this.end();
    }
    if (!yard.world.free(life, m)) return;
    const code = m.line * 2 + (m.dir === 1 ? 0 : 1);
    const here = lot.holds(m.line, yard.streets.along(m) * life.perMeter);
    if (!this.inside) {
      if (here && lot.round.has(code)) {
        this.inside = true;
        this.since = clock;
        yard.feels(m, 'confused');
      } else {
        if (clock - this.since > SEEKS.comes) return this.end();
        if ((this.look -= dt) > 0) return;
        this.look = 2;
        if (!here && yard.routes.lead(m, lot, this.to) === undefined) this.end();
        return;
      }
    }
    if (!here) return this.givesUp();
    if (code !== this.code) {
      this.code = code;
      this.seen.set(m.line, clock);
      if (!this.claim) yard.routes.goRound(m, lot, this.seen);
    }
    if (this.claim) return this.wait(dt);
    if (clock - this.since > this.until) return this.givesUp();
    if (!this.annoyed && clock - this.since > SEEKS.lap) {
      this.annoyed = true;
      yard.feels(m, 'impatient');
    }
    if ((this.look -= dt) > 0) return;
    this.look = SEEKS.looks;
    const free = yard.routes.find(m, lot, SEEKS.reach, true);
    if (free) this.takes(free.spot, free.way);
  }

  /** Enough: it drives off, and doesn't come back for a while. */
  private givesUp() {
    const { yard, lot, owner: m } = this;
    yard.feels(m, 'tired');
    this.end();
    yard.drivers.leaves(m);
    yard.routes.leadOut(m, lot);
  }

  private wait(dt: number) {
    const { yard, owner: m } = this,
      claim = this.claim!;
    if (this.stands && (this.waited += dt) > SEEKS.waits) return this.moveOn();
    const left = this.left();
    if ((this.look -= dt) > 0) return;
    this.look = SEEKS.looks;
    if (left === undefined || left < -1) {
      if (yard.routes.lead(m, this.lot, claim) === undefined) this.moveOn();
    } else if (
      left < SEEKS.behind.within &&
      yard.streets.behind(m, SEEKS.behind.within) >= SEEKS.behind.cars
    )
      this.moveOn();
  }
  /** Others want to get past: somebody else may have the bay. */
  private moveOn() {
    if (this.claim) this.claim.going.taker = undefined;
    this.claim = undefined;
    this.rested = this.yard.clock + SEEKS.rests;
    this.waited = 0;
    this.yard.routes.goRound(this.owner, this.lot, this.seen);
  }

  /** The bay it waited for is free. */
  take(spot: Spot) {
    if (this.over) return;
    const way = this.yard.routes.wayInto(this.owner, this.lot, spot);
    if (way) this.takes(spot, way);
  }
  private takes(spot: Spot, way: Way) {
    this.end();
    this.yard.feels(this.owner, this.lot.rng() < 0.5 ? 'happy' : 'cool');
    this.yard.begin(new Coming(this.yard, this.lot, this.owner, spot, way));
  }
  end() {
    this.over = true;
    if (this.claim) this.claim.going.taker = undefined;
    this.claim = undefined;
  }

  dress(agent: VisibleAgent) {
    if (!this.inside) return;
    const { vehicle, routing } = this.owner;
    const left = this.left();
    if (left === undefined || left > 1.5) {
      this.show(agent, 'seeks', label(vehicle, 'looking for a parking spot'));
      return;
    }
    agent.lamps = hazard(this.yard.world.clock(this.owner), routing?.seed);
    agent.turnSignal = undefined;
    this.show(agent, 'waits', label(vehicle, 'waiting for a parking spot'));
  }
}

/**
 * Where one who wants a bay stops for the car in it, going `dir`: m along the street, behind where that
 * backs out to if it `leaves` the same way, and before where it turns in itself.
 */
export function waitsAt(lot: LotState, spot: Spot, dir: 1 | -1, leaves: boolean): number {
  const along = spot.bay.along / lot.perMeter;
  const before = (at: number) => (along - at) * dir;
  const out = lot.out(spot).find((way) => way.dir === dir)!;
  const back = leaves ? before(lot.gate(spot, out, true)) : 0;
  const into = before(lot.gate(spot, { dir, tail: false }));
  return along - dir * Math.max(SEEKS.short, back + VEHICLES.car.length + 1.3, into + 1);
}
