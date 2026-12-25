/** Spirits among the living. */
import { POINTER } from '../config';
import type { Pose } from '../curves';
import type { FolkloreBody } from '../folklore';
import { frameBetween } from '../frames';
import { inTile } from '../geometry';
import type { LifeEnv } from '../tile/actors';
import { VEHICLES } from '../vehicles';
import type { LifeWorld } from './life-world';

/** `LifeWorld.sampleFolklore`. */
export function sampleFolklore(
  world: LifeWorld,
  weather: Pick<LifeEnv, 'minutes' | 'folkloreDate'> | undefined,
  dt: number,
  pointer?: readonly [number, number],
  cellMeters = 0,
) {
  if (!world.folklore.configured) return;
  const sources = [...world.tiles].map(([key, life]) => ({
    key,
    tile: life.tile,
    geo: life.geo,
    perMeter: life.perMeter,
    owns: (p: { x: number; y: number }) => world.owns(life, p),
  }));
  world.folklore.step(
    sources,
    {
      minutes: weather?.minutes,
      calendar: weather?.folkloreDate,
      clock: world.emojiClock,
      dt,
      ...(pointer ? { pointer: { lngLat: pointer, reachM: POINTER.folklore * cellMeters } } : {}),
    },
    (geometry, ghosts) => {
      const bodies: FolkloreBody[] = [],
        pose: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
      const minX = Math.min(...ghosts.map((p) => p.x)),
        maxX = Math.max(...ghosts.map((p) => p.x)),
        minY = Math.min(...ghosts.map((p) => p.y)),
        maxY = Math.max(...ghosts.map((p) => p.y));
      for (const life of world.tiles.values()) {
        const frame = frameBetween(life.tile, geometry.ref.tile),
          scale = frame.scale / geometry.ref.perMeter;
        for (const m of life.movers) {
          if (
            (m.kind !== 'person' && m.kind !== 'vehicle') ||
            !inTile(m) ||
            !world.owns(life, m) ||
            !life.visibleMover(m, world.lastLevels, world.lastCrowd)
          )
            continue;
          const p = life.pose(m, pose),
            x = frame.x / geometry.ref.perMeter + p.x * scale,
            y = frame.y / geometry.ref.perMeter + p.y * scale,
            size = m.vehicle ? VEHICLES[m.vehicle] : undefined;
          const length = size?.length ?? 0.6,
            width = size?.width ?? 0.5,
            reach = Math.max(
              m.kind === 'person' ? 3 : 0,
              Math.hypot(length / 2 + 0.35, width / 2 + 0.35),
            );
          // Filter the posed center, including lane/curve displacement and any body rotation.
          if (x + reach < minX || x - reach > maxX || y + reach < minY || y - reach > maxY)
            continue;
          bodies.push({
            x,
            y,
            hx: p.hx,
            hy: p.hy,
            length,
            width,
            walker: m.kind === 'person',
          });
        }
      }
      return bodies;
    },
  );
}
