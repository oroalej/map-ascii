/** What a tile's agents do for a moment: honk, brake, make way, and call for others. */
import { type AgentKind, FOLLOW } from '../config';
import { moverShare } from '../mover-share';
import { vehicleEffects } from '../vehicle-effects';
import { VEHICLES } from '../vehicles';
import type { LifeEnv, Mover, StepPass } from './actors';
import type { TileLife } from './tile-life';

export function captureEffects(
  life: TileLife,
  clock: number,
  dt: number,
  env?: LifeEnv,
  shows?: (kind: AgentKind) => boolean,
  near?: (x: number, y: number) => boolean,
  pass?: StepPass,
  gustAt?: (x: number, y: number) => number,
) {
  const enabled = life.effects.begin(
    clock,
    dt,
    env?.effectCellMeters ?? 0,
    env?.wind,
    env?.nextSourceId,
    env?.gust,
    gustAt,
  );
  const visits = life.scenes.visits.size > 0;
  const services = life.scenes.services.size > 0;
  const returned = life.scenes.hasReturnSteps;
  const movers = life.movers;
  if (life.eligible.length < movers.length) life.eligible = new Uint8Array(movers.length);
  const eligible = life.eligible;
  const unfiltered = !life.inspected && !pass?.owns && !shows && !near && !env?.levels && !visits;
  if (unfiltered) eligible.fill(1, 0, movers.length);
  for (let i = 0; i < movers.length; i++) {
    const m = movers[i]!;
    if (!unfiltered)
      eligible[i] = Number(
        life.inspected !== m &&
          (!pass?.owns || pass.owns(m)) &&
          (!shows || shows(m.kind)) &&
          (!near || m.train || near(m.x, m.y)) &&
          (!env?.levels || m.train || m.rank < moverShare(m, env.levels)) &&
          (!visits || !life.scenes.visits.has(m)),
      );
    if (returned && life.scenes.usedReturnStep(m)) eligible[i] = 0;
    if (enabled) {
      if (life.inspected === m) {
        const state = vehicleEffects(m);
        if (state && state.inactiveAt === undefined) state.inactiveAt = clock - dt;
        continue;
      }
      life.effects.capture(m, i, !!eligible[i], life.speeds[i]!, life.caps[i]!, services);
    }
  }
}

/** Accepted body headings include steering, so a yawed long nose cannot count as clear. */
export function emergencyPassFits(life: TileLife, a: Mover, b: Mover) {
  const p = life.pose(a),
    q = life.pose(b),
    sa = VEHICLES[a.vehicle!],
    sb = VEHICLES[b.vehicle!];
  const separation = Math.abs((q.x - p.x) * -a.hy + (q.y - p.y) * a.hx) / life.perMeter;
  const width = (pose: { hx: number; hy: number }, spec: typeof sa) =>
    Math.abs(pose.hx * a.hx + pose.hy * a.hy) * spec.width +
    Math.abs(-pose.hy * a.hx + pose.hx * a.hy) * spec.length;
  return separation >= (width(p, sa) + width(q, sb)) / 2 + FOLLOW.roadGap + FOLLOW.lateralPad;
}
