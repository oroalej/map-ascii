/**
 * Who calls, and from where (mix.ts `calls` tells how often). A bird doesn't sing one note here and
 * the next on the other side of the view: it sits somewhere, near or far, sings a few times in its own
 * voice, and is quiet for a while. What nobody has a place for comes from anywhere within earshot.
 */
import type { Surroundings } from '@atlas/renderer';
import type { Call } from './mix';
import type { ShotName } from './synth';
import { hearFrom } from './view';
import { within, type Cry } from './wild';

/** How many times each calls in a row, and how long it is from one to the next, s. */
const PHRASES: Partial<Record<ShotName, { times: readonly number[]; gap: [number, number] }>> = {
  chirp: { times: [1, 2, 3, 3, 4], gap: [2.2, 4.6] },
  twitter: { times: [1, 1, 2], gap: [2.5, 5] },
  coo: { times: [1, 2, 3], gap: [2.6, 4.4] },
  quack: { times: [1, 1, 2, 3], gap: [1.6, 3.6] },
  meow: { times: [1, 1, 2], gap: [2, 5] },
  bark: { times: [1, 2, 2, 3], gap: [1.8, 4.2] },
  rooster: { times: [1, 1, 2], gap: [8, 14] },
};
/** Somewhere within earshot: more of that is far than near. How near, at least, and how loud there. */
const ANYWHERE = { near: 0.5, gain: 0.45 } as const;
/** So late a call is dropped: the map went unwatched meanwhile, s. */
const LATE = 1;
/** Once the visitor has gone so far, m, or so much closer or farther up, others are heard there. */
const GONE = { meters: 30, zoom: 0.4 } as const;

type View = Parameters<typeof hearFrom>[0];

type Singer = { name: ShotName; who: number; rate: number; level: Cry['level']; left: number; at: number; from: { lng: number; lat: number; zoom: number } }; // prettier-ignore

/** Where a call comes from, and how loud it is there. */
function placeOf({ pan, gain, near }: Call): Cry['level'] {
  if (pan !== null || near !== undefined)
    return {
      ...{ gain: gain * within([0.6, 1]), pan: pan === null ? within([-0.7, 0.7]) : 0.7 * pan },
      ...(near !== undefined && { near }),
    };
  const close = 1 - Math.sqrt(Math.random());
  return {
    gain: gain * (ANYWHERE.gain + (1 - ANYWHERE.gain) * close),
    pan: within([-0.7, 0.7]),
    near: ANYWHERE.near + (1 - ANYWHERE.near) * close,
  };
}

export class Singers {
  private singing: Singer[] = [];

  /** How often somebody begins, a minute, so that there are `perMinute` calls in all. */
  begins({ name, perMinute }: Pick<Call, 'name' | 'perMinute'>): number {
    const times = PHRASES[name]?.times;
    return times ? (perMinute * times.length) / times.reduce((sum, n) => sum + n, 0) : perMinute;
  }

  /** The first call of somebody who begins at `now` (s); `voiceOf` finds them a take (player.ts). */
  begin(s: View, call: Call, now: number, voiceOf: (name: ShotName) => number): Cry {
    const { name } = call;
    const level = placeOf(call);
    const rate = within([0.93, 1.07]);
    const phrase = PHRASES[name];
    if (!phrase) return { name, level, rate };
    const who = voiceOf(name);
    const left = phrase.times[Math.floor(Math.random() * phrase.times.length)]! - 1;
    const [west, south, east, north] = s.bounds;
    const from = { lng: (west + east) / 2, lat: (south + north) / 2, zoom: s.zoom };
    if (left)
      this.singing.push({ name, who, rate, level, left, at: now + within(phrase.gap), from });
    return { name, level, rate, who };
  }

  /** The calls that are due at `now` (s), of those who may still be heard. */
  step(s: View, now: number, heard: readonly Pick<Call, 'name' | 'perMinute'>[]): Cry[] {
    if (!this.singing.length) return [];
    const out: Cry[] = [];
    this.singing = this.singing.filter((singer) => {
      const { name, who, rate, level, at, from } = singer;
      if (at > now) return true;
      if (now - at > LATE || Math.abs(s.zoom - from.zoom) > GONE.zoom) return false;
      if (hearFrom(s, from, true).meters > GONE.meters) return false;
      if (!heard.some((call) => call.name === name && call.perMinute > 0)) return false;
      out.push({
        ...{ name, who },
        rate: rate * within([0.985, 1.015]),
        level: { ...level, gain: level.gain * within([0.7, 1]) },
      });
      singer.at = now + within(PHRASES[name]!.gap);
      return --singer.left > 0;
    });
    return out;
  }
}
