/**
 * What today's events and seasons sound like beyond their people (SPEC.md §4 "Sound"): the renderer
 * says what there is to hear and where (`Surroundings.festive`), and tables.ts what each of it is.
 */
import type { FestiveSound, Surroundings } from '@atlas/renderer';
import { carryOf } from '../carry';
import { SHOT_GAIN } from '../mix';
import type { LoopName, ShotName } from '../synth';
import { closeness, fade, hearFrom, nearness } from '../view';
import type { Cry } from '../wild';
import { FESTIVE_HEARD } from './tables';
import type { FestiveVoice } from './types';

/** What happened longer ago than this, s, is over: nobody hears it late. */
const FRESH = 0.8;
/** One sound follows another of the same name no sooner than this, s. */
const APART = 0.09;
/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;
/** A bell is cast to its note: every stroke of it has the same. */
const CAST: ReadonlySet<ShotName> = new Set(['bell', 'graveBell']);

const voiceOf = ({ of }: FestiveSound): FestiveVoice => FESTIVE_HEARD[of];

/** The loops now: of many places that sound the same, the one that is loudest here. */
export function festiveLoops(s: Pick<Surroundings, 'festive' | 'bounds'>) {
  const out = new Map<LoopName, { level: number; pan: number; near: number; rate?: number }>();
  for (const sound of s.festive) {
    const { lng, lat, level = 1 } = sound;
    const voice = voiceOf(sound);
    if (!('loop' in voice)) continue;
    const from = hearFrom(s, { lng, lat });
    const near = closeness(from, carryOf(voice.loop));
    const loud = level * (voice.gain ?? 1) * fade(near);
    if (loud <= (out.get(voice.loop)?.level ?? 0)) continue;
    out.set(voice.loop, {
      ...{ level: loud, pan: from.pan, near },
      ...(voice.rate !== undefined && { rate: voice.rate }),
    });
  }
  return out;
}

/** What happens once: a rocket, a bell, a cheer. */
export class FestiveShots {
  /** Those that were heard, or passed by, as long as they are told of. */
  private known: ReadonlySet<string> = new Set();
  private last = new Map<string, number>();

  /** What is heard of it at `now`, s. */
  step(s: Surroundings, now: number): Cry[] {
    const out: Cry[] = [];
    const known = new Set<string>();
    for (const sound of s.festive) {
      const { of, lng, lat, level = 1, id, age = 0 } = sound;
      const voice = voiceOf(sound);
      if (!('shot' in voice) || id === undefined) continue;
      const key = `${String(of)}/${id}`;
      known.add(key);
      if (this.known.has(key) || age > FRESH) continue;
      // By turns, and each by turns through its own takes.
      const turn = voice.or ? Math.floor(id / 2) : id;
      const name = voice.or && id % 2 ? voice.or : voice.shot;
      if (now - (this.last.get(name) ?? -Infinity) < APART) continue;
      const from = hearFrom(s, { lng, lat });
      const near = closeness(from, carryOf(name));
      const gain = SHOT_GAIN[name] * level * (voice.gain ?? 1) * nearness(s.zoom) * fade(near); // prettier-ignore
      if (gain < FAINT) continue;
      this.last.set(name, now);
      out.push({
        name,
        rate: (voice.rate ?? 1) * (CAST.has(name) ? 1 : 0.95 + 0.1 * ((id * 0.618) % 1)),
        who: turn,
        level: { gain, pan: 0.7 * from.pan, near },
      });
    }
    this.known = known;
    return out;
  }
}
