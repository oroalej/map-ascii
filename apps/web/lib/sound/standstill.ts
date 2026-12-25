/**
 * Traffic that stands: at a red light, or for minutes where the lights have no power. Left alone, a
 * long queue would be a drone of idling engines and a concert of horns.
 */
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { hearFrom, metersBetween, ramp } from './view';

/** An engine only idles below the first of these speeds, m/s, and is heard in full from the other on. */
const ROLLS = [0.5, 3] as const;
/** How much is heard of one that idles, 0-1, and after how long, s, only half of that: nothing in it changes. */
const IDLES = { share: 0.2, halves: 8 } as const;
/**
 * It is a jam once so many `stand` within so many meters. A horn that nobody asked for is heard at
 * most every `gap` s, and less often the longer the jam lasts: `from` so many s on it takes longer,
 * and after the other `until` s it is only every `most` s.
 */
const HORNS = { stand: 4, within: 110, gap: 10, most: 30, from: 20, until: 90 } as const;
/** Whoever wasn't looked at for this long, s, may have driven anywhere since. */
const STALE = 1;

/** Where it was at the last look, and how fast it went, m/s, and has `stood`, s, once that is known. */
type Vehicle = { lng: number; lat: number; speed?: number; stood: number };

export class Standstill {
  private looked = -Infinity;
  private vehicles: ReadonlyMap<number, Vehicle> = new Map();
  /** For how long there has been a jam, s. */
  private jammed = 0;
  private honked = -Infinity;

  /** Sees who has moved since the last look. */
  step(s: Surroundings, now: number) {
    const since = now - this.looked;
    if (since <= 0) return;
    this.looked = now;
    const before = this.vehicles;
    const fresh = since > STALE;
    const vehicles = new Map<number, Vehicle>();
    let standing = 0;
    for (const agent of s.agents) {
      const { kind, inspectionId: id, lng, lat } = agent;
      // A carabao is as quiet as it goes.
      if (kind !== 'vehicle' || id === undefined || agent.parked || agent.vehicle === 'carabao')
        continue;
      const last = fresh ? undefined : before.get(id);
      if (!last) {
        vehicles.set(id, { lng, lat, stood: 0 });
        continue;
      }
      const speed = metersBetween(last, agent) / since;
      const stands = speed < ROLLS[0];
      vehicles.set(id, { lng, lat, speed, stood: stands ? last.stood + since : 0 });
      if (!stands) continue;
      const from = hearFrom(s, agent);
      if (from.seen > 0 && from.heavy < HORNS.within) standing++;
    }
    this.vehicles = vehicles;
    if (fresh) this.jammed = 0;
    else if (standing >= HORNS.stand) this.jammed += since;
    else this.jammed = Math.max(0, this.jammed - since);
  }

  /** How much a vehicle makes itself heard, 0-1: all there is to hear while it drives. */
  drives({ inspectionId }: SoundingAgent): number {
    const vehicle = inspectionId === undefined ? undefined : this.vehicles.get(inspectionId);
    if (vehicle?.speed === undefined) return 1;
    const idles = IDLES.share / (1 + vehicle.stood / IDLES.halves);
    return idles + (1 - idles) * ramp(...ROLLS, vehicle.speed);
  }

  /** Whether a driver may be heard to honk of their own accord at `now` (s), which then counts. */
  honks(now: number): boolean {
    const { gap, most, from, until } = HORNS;
    if (now - this.honked < gap + (most - gap) * ramp(from, until, this.jammed)) return false;
    this.honked = now;
    return true;
  }
}
