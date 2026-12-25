/**
 * What is told from anywhere in the city, in view or not, and is on its way for a while (travel.ts
 * `across`): the horns of trains (trains.ts), and the dogs that bark and howl at night (dogs.ts).
 */
import type { Surroundings } from '@atlas/renderer';
import { SHOT_GAIN } from './mix';
import type { ShotName } from './synth';
import { across } from './travel';
import { ramp } from './view';
import type { Cry } from './wild';

/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;
/** One this late is dropped: the map went unwatched while it was on its way. */
const LATE_MS = 500;

export type Told = { id: number; who: number; lng: number; lat: number };
/** What it sounds like, how loud beside the usual 1, and from which zooms on it is heard, and in full. */
export type Voice = {
  name: ShotName;
  gain?: number;
  rate?: number;
  from: readonly [number, number];
};

export class Arrivals<T extends Told> {
  /** The ones that were told a tick ago: whoever has just begun to listen doesn't hear those. */
  private told: ReadonlySet<string> | undefined;
  /** On their way here, and since when, ms. */
  private coming: { one: T; at: number }[] = [];

  constructor(private readonly voiceOf: (one: T) => Voice) {}

  /** What gets here before `now + ahead` ms. */
  step(s: Surroundings, all: readonly T[], now: number, ahead: number): Cry[] {
    // A city that begins anew counts anew, so the number alone doesn't do.
    const fresh = new Map(all.map((one) => [`${one.id} ${one.lng}`, one]));
    const { told } = this;
    this.told = new Set(fresh.keys());
    if (s.past) this.coming = [];
    else if (told)
      for (const [key, one] of fresh) if (!told.has(key)) this.coming.push({ one, at: now });
    const out: Cry[] = [];
    this.coming = this.coming.filter(({ one, at }) => {
      const { name, gain: own = 1, rate = 1, from } = this.voiceOf(one);
      const { loud, near, pan, late } = across(s, one, name);
      const due = at + 1000 * late;
      if (due >= now + ahead) return true;
      const gain = SHOT_GAIN[name] * own * loud * ramp(...from, s.zoom);
      if (gain >= FAINT && due >= now - LATE_MS)
        out.push({
          ...{ name, rate, who: one.who },
          level: { gain, pan: 0.7 * pan, near },
          delay: Math.max(0, due - now) / 1000,
        });
      return false;
    });
    return out;
  }
}
