import { metricFrame } from './frames';
import { VEHICLES } from './vehicles';
import { COS20, FOLLOW, JUNCTION, kinematicsOf } from './config';
import { cruise } from './driving';
import { accelShare, hasTemperament } from './temperament';
import type { JunctionTable, Movement } from './junctions';
import type { Mover, TileLife } from './simulate';

type TrafficBody = {
  m: Mover;
  life: TileLife;
  x: number;
  y: number;
  hx: number;
  hy: number;
  length: number;
  velocity: number;
  qx: number;
  qy: number;
  qhx: number;
  qhy: number;
};
type TrafficFrame = { reference: TileLife; x: number; y: number; units: number; scale: number };
const BIN = 32;
/** One ownership-filtered, deduplicated metric traffic index for the entire arbitration step. */
export class JunctionTraffic {
  private reference?: TileLife;
  // Two numeric keys avoid strings and impose no packed-key coordinate range.
  private readonly bins = new Map<number, Map<number, TrafficBody[]>>();
  private readonly bodies = new Map<Mover, TrafficBody>();
  private readonly candidates = new Set<TrafficBody>();
  private readonly cache = new WeakMap<Mover, TrafficBody>();
  private readonly frames = new WeakMap<TileLife, TrafficFrame>();
  private readonly metric = { x: 0, y: 0, scale: 1, radius: 0 };
  begin(reference: TileLife) {
    if (reference !== this.reference) this.bins.clear();
    this.reference = reference;
    for (const row of this.bins.values()) for (const bin of row.values()) bin.length = 0;
    this.bodies.clear();
  }
  private tileFrame(life: TileLife): TrafficFrame {
    const ref = this.reference!;
    let cached = this.frames.get(life);
    if (cached?.reference === ref) return cached;
    const f = metricFrame(life, ref);
    if (!cached) {
      cached = { reference: ref, x: 0, y: 0, units: 0, scale: 0 };
      this.frames.set(life, cached);
    }
    cached.reference = ref;
    cached.x = f.x;
    cached.y = f.y;
    cached.units = f.scale / life.perMeter;
    cached.scale = f.scale;
    return cached;
  }
  add(life: TileLife, m: Mover) {
    if (m.kind !== 'vehicle' || !m.vehicle) return;
    const f = this.tileFrame(life),
      x = f.x + m.x * f.units,
      y = f.y + m.y * f.units,
      qx = Math.round(x * 1000),
      qy = Math.round(y * 1000),
      qhx = Math.round(m.hx * 1000),
      qhy = Math.round(m.hy * 1000);
    // Quantized copies at a bin edge use the same bucket; compare every identity component.
    const bx = Math.floor(qx / (BIN * 1000)),
      by = Math.floor(qy / (BIN * 1000));
    let row = this.bins.get(bx);
    if (!row) this.bins.set(bx, (row = new Map<number, TrafficBody[]>()));
    let bin = row.get(by);
    if (!bin) row.set(by, (bin = []));
    for (const b of bin)
      if (b.qx === qx && b.qy === qy && b.qhx === qhx && b.qhy === qhy && b.m.vehicle === m.vehicle)
        return;
    let body = this.cache.get(m);
    if (!body)
      this.cache.set(
        m,
        (body = { m, life, x, y, hx: m.hx, hy: m.hy, length: 0, velocity: 0, qx, qy, qhx, qhy }),
      );
    body.life = life;
    body.x = x;
    body.y = y;
    body.hx = m.hx;
    body.hy = m.hy;
    body.length = VEHICLES[m.vehicle].length * f.scale;
    body.velocity = Math.max(0, m.v ?? 0) * f.units;
    body.qx = qx;
    body.qy = qy;
    body.qhx = qhx;
    body.qhy = qhy;
    this.bodies.set(m, body);
    bin.push(body);
  }
  private frame(life: TileLife, p: Movement, exit: boolean) {
    const f = this.tileFrame(life),
      a = exit ? p.exit : p.entry;
    const out = this.metric;
    out.x = f.x + (a?.x ?? p.junction.x) * f.units;
    out.y = f.y + (a?.y ?? p.junction.y) * f.units;
    out.scale = f.scale;
    out.radius = p.junction.radius * f.units;
    return out;
  }
  private nearby(x: number, y: number, hx: number, hy: number, reach: number) {
    const x2 = x + hx * reach,
      y2 = y + hy * reach;
    this.candidates.clear();
    for (
      let by = Math.floor((Math.min(y, y2) - 12) / BIN);
      by <= Math.floor((Math.max(y, y2) + 12) / BIN);
      by++
    )
      for (
        let bx = Math.floor((Math.min(x, x2) - 12) / BIN);
        bx <= Math.floor((Math.max(x, x2) + 12) / BIN);
        bx++
      ) {
        const bin = this.bins.get(bx)?.get(by);
        if (bin) for (const b of bin) this.candidates.add(b);
      }
    return this.candidates;
  }
  private inExit(b: TrafficBody, p: Movement, f: ReturnType<JunctionTraffic['frame']>) {
    const dx = b.x - f.x,
      dy = b.y - f.y;
    return (
      dx * p.outHx + dy * p.outHy >= 0 &&
      Math.abs(dx * p.outHy - dy * p.outHx) < JUNCTION.exitHalfWidth * f.scale &&
      b.hx * p.outHx + b.hy * p.outHy > COS20
    );
  }
  occupiesExit(m: Mover, p: Movement, life: TileLife): boolean {
    const b = this.bodies.get(m);
    return !!b && this.inExit(b, p, this.frame(life, p, true));
  }
  /**
   * Whether `b` keeps to another lane of a wide street than the one `m` comes out in, so that it
   * takes up none of its room there. One on its way across them counts in all.
   */
  private otherLane(b: TrafficBody, m: Mover, p: Movement, life: TileLife): boolean {
    if (b.m.maneuver || m.maneuver || b.m.roadShift !== undefined) return false;
    if (life.directionalLanes(p.exit.line).count < 2) return false;
    const width = (VEHICLES[m.vehicle!].width + VEHICLES[b.m.vehicle!].width) / 2;
    // Bodies are kept where they are along the street; how far off its middle is asked here.
    return (
      Math.abs(b.life.offsetOf(b.m) - life.vehicleLane(m, p.exit.line)) > width + FOLLOW.lateralPad
    );
  }
  room(m: Mover, p: Movement, life: TileLife): number {
    const f = this.frame(life, p, true);
    // A moving leader is not a standing exit queue. Compare its rear with the
    // space needed at its estimated unobstructed box clearance, rather than
    // revoking a following grant as soon as the leader crosses the centre.
    // Only a straight, single-member route has this analytic clearance time.
    let time = 0;
    if (!p.junction.linked && p.inHx * p.outHx + p.inHy * p.outHy > 1 - 1e-6) {
      const transform = this.tileFrame(life),
        mx = transform.x + m.x * transform.units,
        my = transform.y + m.y * transform.units,
        distance = Math.max(
          0,
          ((f.x - mx) * p.outHx + (f.y - my) * p.outHy + f.radius) / f.scale +
            VEHICLES[m.vehicle!].length / 2,
        ),
        v = Math.max(0, (m.v ?? m.speed) / life.perMeter),
        // Dry derived cruise is conservative in rain; observed velocity covers deceleration.
        speed = Math.max(v, cruise(m, false) / life.perMeter),
        accel = kinematicsOf(m.vehicle).accel * (hasTemperament(m) ? accelShare(m) : 1),
        accelerating = (speed - v) / accel,
        acceleratingDistance = ((v + speed) * accelerating) / 2;
      if (speed > 0 && distance > 0)
        time =
          distance <= acceleratingDistance
            ? (2 * distance) / (Math.sqrt(v * v + 2 * accel * distance) + v)
            : accelerating + (distance - acceleratingDistance) / speed;
    }
    let room = Infinity;
    for (const b of this.nearby(f.x, f.y, p.outHx, p.outHy, f.radius + 60 * f.scale)) {
      if (b.m === m || !this.inExit(b, p, f) || this.otherLane(b, m, p, life)) continue;
      const past = (b.x - f.x) * p.outHx + (b.y - f.y) * p.outHy;
      // Every downstream body still constrains capacity. A stopped queue has
      // zero forecast displacement, even with a moving leader ahead of it.
      let advance = b.velocity * (b.hx * p.outHx + b.hy * p.outHy) * time;
      // One that pulls over just past the junction stays there, with whoever follows in the box.
      const stop = b.life.scenes.curbSite(b.m);
      if (stop) {
        const t = this.tileFrame(b.life);
        const left = (t.x + stop.x * t.units - b.x) * b.hx + (t.y + stop.y * t.units - b.y) * b.hy;
        if (left > -b.length) advance = Math.min(advance, Math.max(0, left));
      }
      room = Math.min(room, (past + advance - b.length / 2 - f.radius) / f.scale);
    }
    return room;
  }
  atLine(m: Mover, p: Movement, life: TileLife, table: JunctionTable): boolean {
    if (p.ahead / life.perMeter > JUNCTION.atLine) return false;
    const f = this.frame(life, p, false),
      transform = this.tileFrame(life);
    const mx = transform.x + m.x * transform.units,
      my = transform.y + m.y * transform.units;
    const toLine = (f.x - mx) * p.inHx + (f.y - my) * p.inHy;
    for (const b of this.nearby(f.x, f.y, -p.inHx, -p.inHy, 60 * f.scale)) {
      if (b.m === m || table.granted(b.m, p.key) || b.hx * p.inHx + b.hy * p.inHy <= COS20)
        continue;
      const ahead = (b.x - mx) * p.inHx + (b.y - my) * p.inHy;
      if (
        ahead > 1e-6 &&
        ahead < toLine &&
        Math.abs((b.x - f.x) * p.inHy - (b.y - f.y) * p.inHx) < JUNCTION.exitHalfWidth * f.scale
      )
        return false;
    }
    return true;
  }
}
