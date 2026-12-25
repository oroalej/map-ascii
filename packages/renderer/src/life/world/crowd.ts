/** How many are out at this hour, and coming out where nobody stands. */
import { bandVisibility } from '@atlas/shared';
import { EXTENT } from '../../raster/tile-space';
import { type Activity, type AgentKind, isWalker, LIFE_ZOOM } from '../config';
import { frameBetween } from '../frames';
import { bodiesOverlap } from '../occupancy';
import { isOut, type Mover } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { takeAway } from './emergencies';
import type { LifeWorld } from './life-world';
import { RIM } from './shapes';

/** Whose places on the street are looked at as they come out (`comeOut`). */
const COMING_OUT: readonly AgentKind[] = ['vehicle', 'person', 'dog', 'cat'];

/**
 * More are to be seen than the last time: the hour changed, the quality went up, or the map was
 * zoomed in to where they show. Whoever isn't seen stands still while others go through, so one who
 * would show up on top of a vehicle, or a vehicle on top of somebody, leaves the map instead.
 */
export function comeOut(world: LifeWorld, zoom: number) {
  const levels = world.outLevels;
  if (!levels) return;
  let shown = 0;
  COMING_OUT.forEach((kind, i) => {
    if (bandVisibility(LIFE_ZOOM[kind], zoom) >= 1) shown |= 1 << i;
  });
  const fresh: { life: TileLife; m: Mover }[] = [];
  for (const life of world.tiles.values()) {
    const was = world.wasOut.get(life);
    world.wasOut.set(life, { levels, shown });
    if (!was || !shown || (was.levels === levels && was.shown === shown)) continue;
    for (const m of life.movers) {
      const kind = 1 << COMING_OUT.indexOf(m.kind);
      if (
        shown & kind &&
        isOut(m, levels) &&
        !(was.shown & kind && isOut(m, was.levels)) &&
        world.owns(life, m) &&
        // Whoever is about to get on or off is right beside one, and knows what to do.
        life.scenes.transferable(m) &&
        !world.inspection?.held(m) &&
        !world.inspection?.follows(m)
      )
        fresh.push({ life, m });
    }
  }
  if (!fresh.length) return;
  const waiting = new Set(fresh.map(({ m }) => m));
  for (const { life, m } of fresh) {
    waiting.delete(m);
    if (onTop(world, life, m, levels, waiting)) takeAway(world, life, m);
  }
}

/**
 * Whether `m` stands on a vehicle that is out, or as a vehicle on whoever else is on wheels or on
 * foot, but for those in `without`: also on the next tile.
 */
function onTop(
  world: LifeWorld,
  life: TileLife,
  m: Mover,
  levels: Activity,
  without: ReadonlySet<Mover>,
): boolean {
  const [body] = life.groundBodies(m);
  if (!body) return false;
  for (const next of world.tiles.values()) {
    const { x, y, scale } = frameBetween(life.tile, next.tile),
      at = { x: x + m.x * scale, y: y + m.y * scale },
      reach = RIM.near * next.perMeter;
    if (at.x < -reach || at.y < -reach || at.x > EXTENT + reach || at.y > EXTENT + reach) continue;
    const there =
      next === life
        ? body
        : {
            ...body,
            x: (x + body.x * life.perMeter * scale) / next.perMeter,
            y: (y + body.y * life.perMeter * scale) / next.perMeter,
          };
    for (const o of next.movers)
      if (
        o !== m &&
        (o.kind === 'vehicle' || (m.kind === 'vehicle' && isWalker(o.kind))) &&
        Math.abs(o.x - at.x) < reach &&
        Math.abs(o.y - at.y) < reach &&
        isOut(o, levels) &&
        !without.has(o) &&
        world.owns(next, o) &&
        !next.scenes.hidden(o) &&
        next.groundBodies(o).some((b) => bodiesOverlap(there, b))
      )
        return true;
  }
  return false;
}
