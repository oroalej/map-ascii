/** People who stand about: whom and what they turn to. */
import { GATHERER_MOTION, MINGLE, PLACES, SEASON_CROWD } from '../config';
import { chases, choosePlay, gazeGatherer, keepOutside, steerGatherer } from '../gatherer-motion';
import { between, type Gatherer, type GroundGuard } from './actors';
import { gathererRng } from './population';
import type { TileLife } from './tile-life';

export function nextSpot(life: TileLife, g: Gatherer) {
  const previous = { tx: g.tx, ty: g.ty, sign: g.sign };
  chooseTarget(life, g);
  if (!life.canIdle(targetBody(life, g))) {
    Object.assign(g, previous);
    if (!life.canIdle(targetBody(life, g))) {
      g.tx = g.x;
      g.ty = g.y;
    }
  }
}

export function targetBody(life: TileLife, g: Gatherer): Gatherer {
  const dx = g.tx - g.x,
    dy = g.ty - g.y;
  const length = Math.hypot(dx, dy);
  return {
    ...g,
    x: g.tx,
    y: g.ty,
    hx: length > 0 ? dx / length : g.hx,
    hy: length > 0 ? dy / length : g.hy,
  };
}

function chooseTarget(life: TileLife, g: Gatherer) {
  const rng = gathererRng(life, g);
  const { perMeter } = life;
  const reach = 8 * perMeter;
  switch (g.behavior) {
    case 'sit':
      return;
    case 'play':
      choosePlay(g, rng, life.time, perMeter);
      return;
    case 'work': {
      // The next row over, then to its end in the new direction (at most 40 m on).
      g.sign = g.sign === 1 ? -1 : 1;
      let x = g.x - g.ry * 2 * perMeter;
      let y = g.y + g.rx * 2 * perMeter;
      if (Math.hypot(x - g.cx, y - g.cy) > g.outer) {
        // Out of the field: start again from the middle row.
        x = g.cx;
        y = g.cy;
      }
      const qx = x - g.cx;
      const qy = y - g.cy;
      const b = qx * g.rx + qy * g.ry;
      const disc = b * b - (qx * qx + qy * qy - g.outer * g.outer);
      const end = disc > 0 ? -b + g.sign * Math.sqrt(disc) : 0;
      const t = Math.max(-40 * perMeter, Math.min(40 * perMeter, end));
      g.tx = x + g.rx * t;
      g.ty = y + g.ry * t;
      return;
    }
    case 'gather': {
      if (g.inner > 0) {
        // A few meters round the ring, at a new distance from the walls.
        const at = Math.atan2(g.y - g.cy, g.x - g.cx);
        const a = at + ((rng() * 2 - 1) * reach) / Math.max(g.inner, perMeter);
        const d = g.inner + rng() * (g.outer - g.inner);
        g.tx = g.cx + Math.cos(a) * d;
        g.ty = g.cy + Math.sin(a) * d;
      } else {
        // Towards a spot on the grounds, at most `reach` away.
        const a = rng() * Math.PI * 2;
        const d = Math.sqrt(rng()) * g.outer;
        const dx = g.cx + Math.cos(a) * d - g.x;
        const dy = g.cy + Math.sin(a) * d - g.y;
        const k = Math.min(1, reach / (Math.hypot(dx, dy) || 1));
        g.tx = g.x + dx * k;
        g.ty = g.y + dy * k;
      }
      return;
    }
  }
}

/** People at places walk to their next spot, and stand there a while (`PLACES` `pause`). */
export function stepGatherers(
  life: TileLife,
  dt: number,
  near?: (x: number, y: number) => boolean,
  guard?: GroundGuard,
) {
  for (const g of life.gatherers) {
    if (g.buys || g.sent) continue;
    const rng = gathererRng(life, g);
    if (life.inspected === g) continue;
    if (life.ownership && !life.ownership(g)) continue;
    if (g.behavior === 'sit' || (near && !near(g.x, g.y))) continue;
    if (g.momentFacing) {
      // The way they already face, so that ending a look or a talk turns nobody at once.
      g.hx = g.momentFacing.hx;
      g.hy = g.momentFacing.hy;
    }
    if (life.momentHost.moments.busy(g)) {
      g.pause = Math.max(0, g.pause - dt);
      g.pace = 0;
      continue;
    }
    life.aside?.step(
      g,
      life.time,
      life.perMeter,
      (before, minimum) => life.canIdle(g, minimum) && (!guard || guard(g, before, false)),
    );
    if (!life.canIdle(g) || life.wades(g)) g.pause = 0;
    if (g.pause > 0) {
      g.pace = 0;
      g.pause -= dt;
      gaze(life, g, dt, guard);
      continue;
    }
    if (g.tx === g.x && g.ty === g.y) {
      life.nextTarget(g);
      if (g.tx === g.x && g.ty === g.y) {
        // Nowhere to go: stand on where that is allowed.
        if (life.canIdle(g)) g.pause = between(rng, PLACES[g.place].pause);
        continue;
      }
    }
    const before = guard && { ...g };
    const { x, y } = g;
    g.momentFacing = undefined;
    const wanted = steerGatherer(g, dt, life.perMeter, life.aside?.hurries(g));
    const dist = Math.hypot(g.tx - x, g.ty - y);
    life.crossingTarget.x = x + g.hx * life.perMeter;
    life.crossingTarget.y = y + g.hy * life.perMeter;
    const move = life.crossingWaits.limit(
      g,
      life.crossingTarget,
      Math.min(wanted, life.stride(g) * dt),
      life.crossingClock,
      life.crossingMinimum,
    );
    if (move < wanted) g.pace = move / dt;
    const arrived = dist <= Math.max(move, 0.08 * life.perMeter);
    if (!arrived) {
      g.x += g.hx * move;
      g.y += g.hy * move;
      keepOutside(g, x, y);
      g.walked += move / life.perMeter;
    } else if (dist <= move) {
      g.x = g.tx;
      g.y = g.ty;
    }
    if (before && guard && !guard(g, before)) {
      Object.assign(g, before);
      g.pace = 0;
      // Close enough to the people they were joining: they stop there.
      if (g.circle && dist < MINGLE.radius * life.perMeter && life.canIdle(g)) stand(life, g, rng);
      else {
        life.nextTarget(g);
        g.pause = GATHERER_MOTION.balk;
      }
    } else if (arrived) stand(life, g, rng);
  }
}

/** Someone who reached their spot stays a while; people talking stay longer. */
function stand(life: TileLife, g: Gatherer, rng: () => number) {
  g.tx = g.x;
  g.ty = g.y;
  g.pace = 0;
  g.pause = life.canIdle(g)
    ? between(
        rng,
        g.seasonal ? SEASON_CROWD.pause : g.circle ? MINGLE.pause : PLACES[g.place].pause,
      ) * (g.behavior === 'play' && chases(g) ? 0.4 : 1)
    : 0;
}

/** Standing, they turn gently to what they attend to, through the same guard as a step. */
function gaze(life: TileLife, g: Gatherer, dt: number, guard?: GroundGuard) {
  if (g.momentFacing || (g.gazeAt ?? 0) > life.time) return;
  const { hx, hy } = g;
  if (!gazeGatherer(g, dt, life.time, life.perMeter)) {
    if (!g.seasonal && !g.circle) life.momentHost.attend(g, guard);
    return;
  }
  if (life.canIdle(g) && (!guard || guard(g, { ...g, hx, hy }))) return;
  g.hx = hx;
  g.hy = hy;
  g.gazeAt = life.time + 1;
}
