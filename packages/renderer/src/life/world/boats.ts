/** Boats that go from one tile to the next. */
import { FOLLOW } from '../config';
import { frameBetween } from '../frames';
import { bodiesOverlap } from '../occupancy';
import type { Mover } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import type { LifeWorld } from './life-world';

export function boatTransfer(
  world: LifeWorld,
  target: TileLife,
  preview: Mover,
  identity: Mover,
  source: TileLife,
  before = identity,
  reserved: readonly { source: TileLife; target: TileLife; m: Mover }[] = [],
) {
  if (preview.boatShift === undefined) return boatRoom(world, target, preview, identity, reserved);
  const frame = frameBetween(source.tile, target.tile),
    pose = source.pose(before);
  const start = {
    ...preview,
    x: frame.x + pose.x * frame.scale,
    y: frame.y + pose.y * frame.scale,
    hx: pose.hx,
    hy: pose.hy,
    boatShift: undefined,
  };
  return boatSweep(world, target, preview, start, identity, reserved);
}

/** Cursor detours require proven complete water coverage at every swept pose. */
export function boatSweep(
  world: LifeWorld,
  life: TileLife,
  mover: Mover,
  before = mover,
  identity = mover,
  reserved: readonly { source: TileLife; target: TileLife; m: Mover }[] = [],
) {
  const terrain = world.groundTerrain;
  if (!terrain || !terrain.water.polygons.length) return false;
  const o = terrain.origins.get(life)!;
  const a = life.pose(before),
    b = life.pose(mover);
  const steps = Math.max(
    1,
    Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / life.perMeter / 0.3),
    Math.ceil(Math.hypot(b.hx - a.hx, b.hy - a.hy) * 12),
  );
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      hx = a.hx + (b.hx - a.hx) * t,
      hy = a.hy + (b.hy - a.hy) * t;
    const norm = Math.hypot(hx, hy) || 1;
    const sample = {
      ...mover,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      hx: hx / norm,
      hy: hy / norm,
    };
    delete sample.boatShift; // The sample coordinates already contain the accepted offset.
    const bodies = life.groundBodies(sample).map((body) => ({
      ...body,
      x: o.x + body.x * o.scale,
      y: o.y + body.y * o.scale,
      length: body.length * o.scale,
      width: body.width * o.scale,
    }));
    if (
      terrain.blocked.hits(bodies) ||
      !terrain.water.contains(bodies) ||
      !boatRoom(world, life, sample, identity, reserved)
    )
      return false;
  }
  return true;
}

export function boatRoom(
  world: LifeWorld,
  target: TileLife,
  preview: Mover,
  identity: Mover,
  reserved: readonly { source: TileLife; target: TileLife; m: Mover }[],
) {
  const bodies = target.groundBodies(preview);
  for (const life of world.tiles.values()) {
    const f = frameBetween(life.tile, target.tile);
    const scale = (f.scale * life.perMeter) / target.perMeter;
    for (const m of life.movers) {
      if (m === identity || m.kind !== 'boat' || !world.owns(life, m)) continue;
      const other = life.groundBodies(m).map((b) => ({
        ...b,
        x: f.x / target.perMeter + b.x * scale,
        y: f.y / target.perMeter + b.y * scale,
        length: b.length * scale + FOLLOW.minGap * 2,
        width: b.width * scale,
      }));
      if (bodies.some((a) => other.some((b) => bodiesOverlap(a, b)))) return false;
    }
  }
  for (const intent of reserved) {
    if (intent.m.kind !== 'boat' || intent.target !== target) continue;
    const projected = target.projectFrom(intent.m, intent.source);
    if (
      projected &&
      bodies.some((a) => target.groundBodies(projected).some((b) => bodiesOverlap(a, b)))
    )
      return false;
  }
  return true;
}
