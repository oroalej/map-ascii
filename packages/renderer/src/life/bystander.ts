/**
 * Whoever is nearest to what is heard at a bank (SPEC.md §4 "Water"): a boat's waves that come in, or
 * bamboo that creaks in a gust, or a piece of the bank that falls in. They stop and look; bamboo that creaks in the dark hurries them on. From
 * a creek or a river in flood they back away, and warn the others.
 * Simulate.ts knows who they are and what they are at (`notice`).
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import { inside } from '../wildlife/plane';
import type { LngLatBounds } from './procession';

/** What the simulation is told with a step was heard since the last one, and where. */
export type Heard = {
  kind: 'lap' | 'creak' | 'torrent' | 'slump';
  lng: number;
  lat: number;
  calm?: true;
};
export const isHeard = <T extends { kind: string }>(cue: T): cue is T & Heard =>
  cue.kind in NOTICED;

/**
 * From so far off it is noticed, m, and by one of them every so many seconds. Few people walk right at
 * the water, and both carry far over it.
 */
export const NOTICED: Readonly<Record<Heard['kind'], { reach: number; apart: number }>> = {
  lap: { reach: 35, apart: 11 },
  creak: { reach: 45, apart: 9 },
  torrent: { reach: 16, apart: 5 },
  slump: { reach: 45, apart: 8 },
};
/** How long they stop to look, s, where there is so much room to stand, m; and when it is dark, degrees. */
export const LOOKS = { seconds: 1.8, room: 1, dark: -4 } as const;
/** How long they hurry off from water in flood, s. */
export const BACKS_AWAY = 4;
/** The same one looks up only so often, s. */
const AGAIN = 40;

export type Bystander = { owner: object; agent: { kind: string; vehicle?: unknown; lng: number; lat: number } }; // prettier-ignore

export class Bystanders {
  private readonly last = new Map<Heard['kind'], number>();
  private readonly looked = new WeakMap<object, number>();

  /** Who in the view may notice it, the nearest first: nobody for a while after somebody did. */
  near<T extends Bystander>(
    { kind, lng, lat }: Heard,
    people: Iterable<T | undefined>,
    clock: number,
    view?: LngLatBounds,
  ): T[] {
    const { reach, apart } = NOTICED[kind];
    if (Math.abs(clock - (this.last.get(kind) ?? -Infinity)) < apart) return [];
    const wide = Math.cos((lat * Math.PI) / 180);
    const found: { who: T; away: number }[] = [];
    for (const who of people) {
      if (!who || who.agent.kind !== 'person' || who.agent.vehicle) continue;
      if (Math.abs(clock - (this.looked.get(who.owner) ?? -Infinity)) < AGAIN) continue;
      const { agent } = who;
      if (view && !inside(view, [agent.lng, agent.lat])) continue;
      const away = METERS_PER_DEGREE * Math.hypot((agent.lng - lng) * wide, agent.lat - lat);
      if (away <= reach) found.push({ who, away });
    }
    return found.sort((a, b) => a.away - b.away).map(({ who }) => who);
  }
  /** Somebody did. */
  noticed({ kind }: Heard, owner: object, clock: number) {
    this.last.set(kind, clock);
    this.looked.set(owner, clock);
  }
}
