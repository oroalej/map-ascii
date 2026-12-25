/**
 * Somebody stands about at the edge of a street, a little too far out, and a driver waits behind
 * them. After a moment that one honks, and they step aside for good (step-aside.ts). Without it
 * either would stand there until the other has gone.
 */
import type { Gatherer, Mover } from './tile/actors';
import type { TileLife } from './tile/tile-life';
import { VEHICLES } from './vehicles';

export const IN_THE_WAY = {
  /** So long a driver waits before the first honk, and before the next one, s. */
  after: 4,
  again: 6,
  /** How far before its bumper, and off its middle, whoever is in its way can stand, m. */
  ahead: 6,
  aside: 3,
} as const;

const asked = (life: TileLife, g: Gatherer) =>
  !g.buys && !g.sent && !life.momentHost.moments.busy(g);

/** Who stands about nearest before a driver's bumper. */
function before(life: TileLife, m: Mover): Gatherer | undefined {
  const { perMeter } = life,
    at = life.pose(m),
    bumper = VEHICLES[m.vehicle!].length / 2;
  let nearest: Gatherer | undefined,
    least: number = IN_THE_WAY.ahead;
  for (const g of life.gatherers) {
    const dx = (g.x - at.x) / perMeter,
      dy = (g.y - at.y) / perMeter,
      ahead = dx * at.hx + dy * at.hy - bumper;
    if (ahead < -1 || ahead > least || Math.abs(dx * at.hy - dy * at.hx) > IN_THE_WAY.aside)
      continue;
    if (!asked(life, g)) continue;
    [nearest, least] = [g, ahead];
  }
  return nearest;
}

/** `held`: whether somebody on foot keeps a driver standing in this step. */
export function askAside(life: TileLife, m: Mover, held: boolean, dt: number, clock?: number) {
  if (!held) {
    if (m.behindSomeone !== undefined) m.behindSomeone = undefined;
    return;
  }
  m.behindSomeone = (m.behindSomeone ?? 0) + dt;
  if (m.behindSomeone < IN_THE_WAY.after) return;
  m.behindSomeone = IN_THE_WAY.after - IN_THE_WAY.again;
  const g = before(life, m);
  if (!g) return;
  life.shoo(g, false);
  if (clock === undefined) return;
  life.requestEmoji(m, 'driver', 'honk', clock);
  life.requestEmoji(g, 'person', 'rushing', clock, undefined, 0.6);
}
