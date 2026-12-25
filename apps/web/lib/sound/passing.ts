import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { clamp, metersBetween, ramp } from './view';

/** In life, m/s: the pitch shifts by a vehicle's speed towards the visitor over this. */
const SOUND = 343;
/**
 * City traffic is slow, and shifts by a semitone at the most as it passes. An ear that has only the
 * map to go by needs this much more of it, but never more than `most` either way.
 */
const SHIFT = { times: 2.5, most: 0.09 } as const;
/** The visitor listens from so far above the street, m: the pitch glides down, and doesn't fall. */
const ABOVE = 9;
/** Far off it runs at its own pitch, which rises as it comes: how `near` it is for that, 0-1. */
const NEAR = [0.15, 0.6] as const;
/** Faster than this, m/s, nobody drove there: they were put somewhere else. */
const FASTEST = 45;
/** Of a new speed so much is taken over at each look, so that a stop is no jolt. */
const EASE = 0.5;

type Vehicle = { lng: number; lat: number; at: number; closing: number };

/** How fast the vehicles that are heard come towards the visitor, followed from look to look. */
export class Passing {
  private known = new Map<number, Vehicle>();

  /**
   * The pitch of each, as a rate, by who it is. `heard`: whose engine or siren is heard now, and how
   * near they are. `now` is in s.
   */
  step(
    { bounds: [west, south, east, north], replay }: Pick<Surroundings, 'bounds' | 'replay'>,
    now: number,
    heard: Iterable<{ who?: SoundingAgent; near: number }>,
  ): ReadonlyMap<number, number> {
    const ear = { lng: (west + east) / 2, lat: (south + north) / 2 };
    const known = new Map<number, Vehicle>();
    const rates = new Map<number, number>();
    for (const { who, near } of heard) {
      const id = who?.inspectionId;
      if (!who || id === undefined) continue;
      const { lng, lat } = who;
      const vehicle = this.known.get(id) ?? { lng, lat, at: now, closing: 0 };
      const since = now - vehicle.at;
      if (since > 0) {
        // From where the visitor is now to both places: moving the map isn't driving.
        const away = (at: Pick<Vehicle, 'lng' | 'lat'>) =>
          Math.hypot(ABOVE, metersBetween(ear, at));
        const moved = metersBetween(vehicle, who) / since;
        const closing = moved < FASTEST && !replay ? (away(vehicle) - away(who)) / since : 0;
        vehicle.closing += EASE * (closing - vehicle.closing);
      }
      known.set(id, Object.assign(vehicle, { lng, lat, at: now }));
      const shift = clamp((SHIFT.times * vehicle.closing) / SOUND, -SHIFT.most, SHIFT.most);
      rates.set(id, 1 + shift * ramp(...NEAR, near));
    }
    this.known = known;
    return rates;
  }
}
