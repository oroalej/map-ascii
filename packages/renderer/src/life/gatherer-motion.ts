/**
 * How people at places carry themselves (SPEC.md §4 "Places"): eased, curving walks, loose
 * circles of people talking, gentle glances, and play that follows a shared moving point. Pure
 * motion: `simulate.ts` admits every step against crossings, terrain and other bodies.
 */
import { GATHERER_MOTION, MINGLE, PLAY } from './config';
import { easeSpeed } from './pet-motion';
import type { Gatherer } from './simulate';

/** Where a few people stand facing each other: its center, and the way out to the first. */
export type GatherCircle = Readonly<{ x: number; y: number; ax: number; ay: number; size: number }>;
type Point = { x: number; y: number };

/** A stable 0–1 share for someone (by a 0–1 trait) and a number; draws from no random stream. */
export function traitShare(trait: number, k: number): number {
  let h = Math.imul(Math.floor(trait * 4294967296) ^ Math.imul(k + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Turn a unit heading toward (`dx`, `dy`) by at most `limit` radians. */
export function turnToward(g: Gatherer, dx: number, dy: number, limit: number) {
  const angle = Math.atan2(g.hx * dy - g.hy * dx, g.hx * dx + g.hy * dy);
  const by = Math.max(-limit, Math.min(limit, angle));
  const c = Math.cos(by),
    s = Math.sin(by);
  const hx = g.hx * c - g.hy * s,
    hy = g.hx * s + g.hy * c;
  const norm = Math.hypot(hx, hy) || 1;
  g.hx = hx / norm;
  g.hy = hy / norm;
}

/**
 * Turn someone toward where they are going and ease their pace, returning how far they go this
 * step along their heading. They round what they stand about (`inner`) instead of crossing it.
 */
export function steerGatherer(g: Gatherer, dt: number, perMeter: number, hurried = false): number {
  // In a hurry they turn and set off as quickly as at play.
  const rule = GATHERER_MOTION[hurried ? 'play' : g.behavior];
  let dx = g.tx - g.x,
    dy = g.ty - g.y;
  const dist = Math.hypot(dx, dy) || 1;
  if (g.inner > 0) {
    const ox = g.x - g.cx,
      oy = g.y - g.cy;
    const out = Math.hypot(ox, oy) || 1;
    const t = -(ox * dx + oy * dy) / (dist * dist);
    // The straight way passes too close: along the tangent, on the target's side.
    if (t > 0 && t < 1 && Math.hypot(ox + dx * t, oy + dy * t) < g.inner * 0.99) {
      const side = ox * dy - oy * dx >= 0 ? 1 : -1;
      const sin = Math.min(1, g.inner / out);
      const cos = Math.sqrt(1 - sin * sin);
      dx = (-ox * cos - oy * side * sin) / out;
      dy = (-oy * cos + ox * side * sin) / out;
    }
  }
  turnToward(g, dx, dy, rule.turn * dt);
  const facing = Math.max(0, (g.hx * dx + g.hy * dy) / (Math.hypot(dx, dy) || 1));
  const ease = rule.ease * perMeter;
  // Slow into turns and into the spot itself.
  const target = Math.min(
    g.speed * (g.drive ?? 1) * facing * facing,
    Math.max(0.15 * perMeter, Math.sqrt(2 * ease * dist)),
  );
  g.pace = easeSpeed(g.pace ?? 0, target, ease, 1.5 * ease, dt);
  return g.pace * dt;
}

/** Keep someone who was outside the walls outside them. */
export function keepOutside(g: Gatherer, wasX: number, wasY: number) {
  if (g.inner <= 0) return;
  const dx = g.x - g.cx,
    dy = g.y - g.cy;
  const d = Math.hypot(dx, dy);
  if (d <= 0 || d >= g.inner || Math.hypot(wasX - g.cx, wasY - g.cy) < g.inner - 1e-6) return;
  g.x = g.cx + (dx * g.inner) / d;
  g.y = g.cy + (dy * g.inner) / d;
}

const spot: Point = { x: 0, y: 0 };

/** Where the play is on a pitch at `time`: a point wandering smoothly from spot to spot. */
export function playPoint(g: Gatherer, time: number, perMeter: number, out: Point): Point {
  const leg = Math.max(PLAY.leg, g.outer / perMeter / PLAY.speed);
  const at = time / leg;
  const k = Math.floor(at);
  const u = at - k;
  const t = u * u * (3 - 2 * u);
  // The pitch's own trait, so everyone on it shares the point.
  const trait = Math.abs(Math.sin(g.cx * 0.7 + g.cy * 1.3 + (g.source ?? 0)));
  let x = 0,
    y = 0;
  for (let i = 0; i < 2; i++) {
    const a = traitShare(trait, 2 * (k + i)) * Math.PI * 2;
    const d = Math.sqrt(traitShare(trait, 2 * (k + i) + 1)) * PLAY.reach * g.outer;
    const w = i ? t : 1 - t;
    x += Math.cos(a) * d * w;
    y += Math.sin(a) * d * w;
  }
  out.x = g.cx + x;
  out.y = g.cy + y;
  return out;
}

/** Whether a player goes after the play, rather than keeping a distance from it. */
export const chases = (g: Gatherer) => traitShare(g.rank, 3) < PLAY.chasers;

/** A player's next spot: near the play for those after it, spread about it for the others. */
export function choosePlay(g: Gatherer, rng: () => number, time: number, perMeter: number) {
  const { x, y } = playPoint(g, time + PLAY.lead, perMeter, spot);
  const chasing = chases(g);
  const far = Math.max(PLAY.near[1] * perMeter, PLAY.spread * g.outer);
  const [lo, hi] = chasing
    ? [PLAY.near[0] * perMeter, PLAY.near[1] * perMeter]
    : [PLAY.near[1] * perMeter, far];
  const a = (traitShare(g.rank, 1) + time / PLAY.drift + (rng() - 0.5) * 0.25) * Math.PI * 2;
  const d = lo + (hi - lo) * (0.7 * traitShare(g.rank, 2) + 0.3 * rng());
  let dx = x + Math.cos(a) * d - g.cx,
    dy = y + Math.sin(a) * d - g.cy;
  const over = Math.hypot(dx, dy) / g.outer;
  if (over > 1) {
    dx /= over;
    dy /= over;
  }
  g.tx = g.cx + dx;
  g.ty = g.cy + dy;
  // A burst after the play or to catch up with it, else a jog.
  const burst = Math.hypot(g.tx - g.x, g.ty - g.y) > PLAY.burst * perMeter;
  g.drive = burst ? 1 : chasing ? 0.75 : 0.35 + 0.25 * traitShare(g.rank, 4);
}

/** Leave a circle; the last one left there just stands. */
export function leaveCircle(g: Gatherer, people: readonly Gatherer[]) {
  const { circle } = g;
  if (!circle) return;
  g.circle = undefined;
  let last: Gatherer | undefined;
  let left = 0;
  for (const other of people)
    if (other.circle === circle) {
      last = other;
      left++;
    }
  if (left === 1) last!.circle = undefined;
}

/** A place in a circle: across from the first, then either side; never evenly spaced. */
function standAt(g: Gatherer, circle: GatherCircle, slot: number, perMeter: number) {
  const r = MINGLE.radius * (0.92 + 0.22 * traitShare(g.rank, 5)) * perMeter;
  const cos = slot === 0 ? 1 : slot === 1 ? -1 : 0;
  const sin = slot === 2 ? 1 : slot === 3 ? -1 : 0;
  g.tx = circle.x + (circle.ax * cos - circle.ay * sin) * r;
  g.ty = circle.y + (circle.ay * cos + circle.ax * sin) * r;
  g.slot = slot;
}

const withinGrounds = (g: Gatherer) => {
  const d = Math.hypot(g.tx - g.cx, g.ty - g.cy);
  return d >= g.inner && d <= g.outer;
};

/**
 * Head for the nearest person standing at the same place, or the circle they are in, leaving the
 * target alone when nobody has room. Only ever toward someone out whenever `g` is (a lower
 * `rank`), so nobody is seen talking to a person who is not shown. Runs when someone picks where
 * to go next, not each step.
 */
export function joinCircle(
  g: Gatherer,
  people: readonly Gatherer[],
  perMeter: number,
  fits: (g: Gatherer) => boolean,
): boolean {
  const { tx, ty } = g;
  let host: Gatherer | undefined;
  let best = (MINGLE.reach * perMeter) ** 2;
  for (const h of people) {
    if (h === g || h.source !== g.source || h.place !== g.place || h.seasonal) continue;
    if (h.rank >= g.rank || h.pause < MINGLE.linger) continue;
    const d = (h.x - g.x) ** 2 + (h.y - g.y) ** 2;
    if (d >= best) continue;
    if (h.circle) {
      let members = 0;
      for (const o of people) if (o.circle === h.circle) members++;
      if (members >= h.circle.size) continue;
    }
    best = d;
    host = h;
  }
  if (!host) return false;
  const room = () => withinGrounds(g) && fits(g);
  if (host.circle) {
    const { circle } = host;
    let taken = 0;
    for (const o of people) if (o.circle === circle) taken |= 1 << (o.slot ?? 0);
    for (let slot = 0; slot < 4; slot++) {
      if (taken & (1 << slot)) continue;
      standAt(g, circle, slot, perMeter);
      if (room()) {
        g.circle = circle;
        awaitThem(g, people);
        return true;
      }
    }
  } else {
    const d = Math.hypot(g.x - host.x, g.y - host.y);
    let ux = d > 0 ? (g.x - host.x) / d : host.hx,
      uy = d > 0 ? (g.y - host.y) / d : host.hy;
    // On the side they come from, else a quarter turn on.
    for (let turn = 0; turn < 4; turn++) {
      const r = MINGLE.radius * perMeter;
      const circle: GatherCircle = {
        x: host.x + ux * r,
        y: host.y + uy * r,
        ax: -ux,
        ay: -uy,
        size: 2 + Math.floor(traitShare(host.rank, 6) * 3),
      };
      standAt(g, circle, 1, perMeter);
      if (room()) {
        g.circle = host.circle = circle;
        host.slot = 0;
        awaitThem(g, people);
        return true;
      }
      [ux, uy] = [-uy, ux];
    }
  }
  g.tx = tx;
  g.ty = ty;
  return false;
}

/** The people already standing there see them coming, and wait for them. */
function awaitThem(g: Gatherer, people: readonly Gatherer[]) {
  const walk = Math.hypot(g.tx - g.x, g.ty - g.y) / g.speed;
  for (const o of people)
    if (o !== g && o.circle === g.circle && o.pause > 0)
      o.pause = Math.max(o.pause, 1.5 * walk + MINGLE.stay);
}

/** At the start, some already stand together. Later arrivals join earlier ones. */
export function settleCircles(
  people: readonly Gatherer[],
  from: number,
  perMeter: number,
  fits: (g: Gatherer) => boolean,
) {
  for (let i = from; i < people.length; i++) {
    const g = people[i]!;
    if (g.circle || g.seasonal || g.behavior !== 'gather') continue;
    if (traitShare(g.rank, 7) >= MINGLE.join || !joinCircle(g, people, perMeter, fits)) continue;
    g.x = g.tx;
    g.y = g.ty;
    const dx = g.circle!.x - g.x,
      dy = g.circle!.y - g.y;
    const d = Math.hypot(dx, dy) || 1;
    g.hx = dx / d;
    g.hy = dy / d;
    const host = people.find((h) => h !== g && h.circle === g.circle && h.slot === 0);
    if (host) {
      host.hx = -host.circle!.ax;
      host.hy = -host.circle!.ay;
    }
  }
}

/**
 * Turn someone standing toward what holds their attention: the middle of their circle, the
 * monument, or the play, else about them, glancing aside now and then. False when they already
 * face it, so most standing people cost no clearance check.
 */
export function gazeGatherer(g: Gatherer, dt: number, time: number, perMeter: number): boolean {
  if (g.seasonal || g.behavior === 'work' || g.behavior === 'sit') return false;
  let dx = 1,
    dy = 0,
    angle = 0;
  if (g.behavior === 'play') {
    const { x, y } = playPoint(g, time, perMeter, spot);
    dx = x - g.x;
    dy = y - g.y;
  } else if (g.place === 'monument' && !g.circle) {
    dx = g.cx - g.x;
    dy = g.cy - g.y;
  } else {
    const beat = MINGLE.glance[0] + (MINGLE.glance[1] - MINGLE.glance[0]) * traitShare(g.rank, 8);
    const k = Math.floor(time / beat + g.rank * 16);
    const share = traitShare(g.rank, 16 + 2 * k);
    if (share < MINGLE.glances) angle = (2 * (share / MINGLE.glances) - 1) * MINGLE.aside;
    if (g.circle) {
      dx = g.circle.x - g.x;
      dy = g.circle.y - g.y;
    } else angle += traitShare(g.rank, 17 + 2 * Math.floor(k / 4)) * Math.PI * 2;
  }
  if (angle) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    [dx, dy] = [dx * c - dy * s, dx * s + dy * c];
  }
  const length = Math.hypot(dx, dy);
  const facing = g.hx * dx + g.hy * dy;
  if (length < 1e-9 || facing >= length * GATHERER_MOTION.faced) return false;
  turnToward(g, dx, dy, (g.behavior === 'play' ? 4 : MINGLE.turn) * dt);
  return true;
}
