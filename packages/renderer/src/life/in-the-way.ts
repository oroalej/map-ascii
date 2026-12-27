/**
 * Somebody stands about at the edge of a street, a little too far out, and a driver waits behind
 * them. After a moment that one honks, and they step aside for good (step-aside.ts). Without it
 * either would stand there until the other has gone. And it squeezes by, as whoever only waits
 * beside the lane, at a crossing, takes up less of it than the character they are drawn as. Where that
 * isn't enough by the next honk, whoever waits for a ride there gives it up and goes back in.
 */
import { ADULT_BODY } from './occupancy';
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
  /** Once it moves again, it still goes by as close as that for so long, s. */
  past: 5,
} as const;

const asked = (life: TileLife, g: Gatherer) =>
  !g.buys && !g.sent && !life.momentHost.moments.busy(g);

/** Which of them stands nearest before a driver's bumper. */
function before<T extends Gatherer | Mover>(
  life: TileLife,
  m: Mover,
  those: Iterable<T>,
): T | undefined {
  const { perMeter } = life,
    at = life.pose(m),
    bumper = VEHICLES[m.vehicle!].length / 2;
  let nearest: T | undefined,
    least: number = IN_THE_WAY.ahead;
  for (const g of those) {
    const dx = (g.x - at.x) / perMeter,
      dy = (g.y - at.y) / perMeter,
      ahead = dx * at.hx + dy * at.hy - bumper;
    if (ahead < -1 || ahead > least || Math.abs(dx * at.hy - dy * at.hx) > IN_THE_WAY.aside)
      continue;
    [nearest, least] = [g, ahead];
  }
  return nearest;
}

/** How much of a drawn character, `size` m wide, a driver who squeezes by leaves out on each side, m. */
export const squeezed = (m: Mover, size: number) =>
  m.squeezes ? Math.max(0, (size - ADULT_BODY.width) / 2) : 0;

/** `held`: whether somebody on foot keeps a driver standing in this step. */
export function askAside(life: TileLife, m: Mover, held: boolean, dt: number, clock?: number) {
  if (!held) {
    if (m.behindSomeone !== undefined) m.behindSomeone = undefined;
    if (m.squeezes !== undefined) m.squeezes = m.squeezes > dt ? m.squeezes - dt : undefined;
    return;
  }
  m.behindSomeone = (m.behindSomeone ?? 0) + dt;
  if (m.behindSomeone < IN_THE_WAY.after) return;
  m.behindSomeone = IN_THE_WAY.after - IN_THE_WAY.again;
  const tried = m.squeezes !== undefined;
  m.squeezes = IN_THE_WAY.past;
  const stands = before(
    life,
    m,
    life.gatherers.filter((g) => asked(life, g)),
  );
  if (stands) life.shoo(stands, false);
  // Whoever waits for a ride gives it up if the driver can't squeeze by them.
  const waits = !stands && tried ? before(life, m, life.scenes.atCurb()) : undefined;
  if (waits) life.scenes.wake(waits);
  const g = stands ?? waits;
  if (!g) return;
  if (clock === undefined) return;
  life.requestEmoji(m, 'driver', 'honk', clock);
  life.requestEmoji(g, 'person', 'rushing', clock, undefined, 0.6);
}
