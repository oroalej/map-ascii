/**
 * How little each driver sees, in the morning's fog where it drives (street-fog.ts) or in a downpour,
 * and so how it drives there (`DRIVE.fog`): slower, further behind whoever is ahead, and past nobody.
 * It comes over a driver gradually, both on the way into a bank and when the visitor picks a foggy
 * hour or a storm, so that nobody brakes hard for it. It is kept beside the movers and not in them:
 * they stay what they are in clear air, and take it along to the next tile.
 */
import { tileToLngLat } from '@atlas/shared';
import { DRIVE } from './config';
import { isUrgent } from './emergency';
import type { LifeEnv, Mover, TileLife } from './simulate';
import { ramp } from './sky';
import { blindIn } from './street-fog';

/** How blind a driver is by now and will be, 0-1, and in how many s it is looked at again. */
type Sight = { now: number; there: number; left: number };
const sights = new WeakMap<Mover, Sight>();

/** The drivers of one tile. */
export class DriverSight {
  /** Whether anyone still drives as if blind. */
  private any = false;

  /** Once per step, before anyone chooses a speed. */
  step(
    { tile, movers }: Pick<TileLife, 'tile' | 'movers'>,
    { fog: lies, rainfall = 0 }: Pick<LifeEnv, 'fog' | 'rainfall'>,
    dt: number,
  ) {
    const { from, blind } = DRIVE.downpour;
    const pours = blind * ramp(rainfall, from, 1);
    const hidden = !!lies || pours > 0;
    if (!hidden && !this.any) return;
    this.any = hidden;
    const eased = dt / DRIVE.fog.seconds;
    for (const m of movers) {
      if (m.kind !== 'vehicle' || !m.vehicle) continue;
      let sight = sights.get(m);
      if (!sight && !hidden) continue;
      const fresh = !sight;
      if (!sight) sights.set(m, (sight = { now: 0, there: 0, left: m.rank * DRIVE.fog.look }));
      sight.left -= dt;
      if (fresh || !hidden || sight.left <= 0) {
        sight.there = isUrgent(m) ? 0 : Math.max(pours, blindIn(lies, tileToLngLat(tile, m)));
        if (sight.left <= 0) sight.left = DRIVE.fog.look;
      }
      const { now, there } = sight;
      // Whoever has not driven yet has been in it all along.
      if (fresh && m.v === undefined) sight.now = there;
      else sight.now = there > now ? Math.min(there, now + eased) : Math.max(there, now - eased);
      if (sight.now > 0) this.any = true;
    }
  }

  /** How little a driver sees, 0-1: 0 in clear air, and on an emergency run, which goes by its own rules. */
  of(m: Mover): number {
    return this.any && !isUrgent(m) ? (sights.get(m)?.now ?? 0) : 0;
  }
}
