import type { Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import type { Level, LocalSounds } from './mix';
import { calledOut, type Answer } from './taps';
import { closeness, fade, hearFrom, nearness } from './view';

/** What is heard of one vendor: `level.gain` is by how close they are, before the sound's own. */
export type Hawked = { sound: Answer; level: Level; who?: number };

/** A vendor who calls of their own accord is heard only this long after another, s, and softly. */
const CALL_GAP = 10;
const SOFTLY = 0.6;
/** The first portion is heard, and this share of the others. */
const SCOOPS = 0.6;
/** Whoever got the first one tastes it this much later, s, or cracks it if it is an egg. */
const TASTE = 1.7;
const CRACK = 0.8;
/** Quieter than this, nobody would hear it. */
const AUDIBLE = 0.02;
/** Vendors not looked at for this long, s, may have done anything since. */
const STALE = 1;

/** The street vendors' own calls, and what is heard while they serve, by what has changed since the last look. */
export class Vendors {
  private known = new Map<number, { calls: number; served: number }>();
  private looked = -Infinity;
  private called = -Infinity;

  /** What is new at `now` (s). Whoever `answered` a click has been heard already. */
  step(
    s: Surroundings,
    now: number,
    local: LocalSounds = {},
    answered?: { has(id: number): boolean },
  ): Hawked[] {
    if (now - this.looked > STALE) this.known.clear();
    this.looked = now;
    const known: typeof this.known = new Map();
    const out: Hawked[] = [];
    for (const agent of s.agents) {
      const { peddler, inspectionId: id } = agent;
      if (!peddler || id === undefined) continue;
      const { calls = 0, stand } = peddler;
      const served = stand?.served ?? 0;
      const last = this.known.get(id);
      known.set(id, { calls, served });
      if (!last) continue;
      const hear = (sound: Answer, softly = 1, who?: number) => {
        const from = hearFrom(s, agent);
        const near = closeness(from, carryOf(sound.name));
        const gain = nearness(s.zoom) * fade(near) * softly;
        if (gain < AUDIBLE) return false;
        out.push({ sound, level: { gain, pan: 0.7 * from.pan, near }, who });
        return true;
      };
      if (calls > last.calls && !answered?.has(id) && now - this.called > CALL_GAP) {
        const call = calledOut(agent, local);
        // A bell is heard now and then anyway (mix.ts), but for whoever was asked to ring it.
        if (call && (call.words || stand) && hear(call, SOFTLY, call.who ?? id)) this.called = now;
      }
      if (served <= last.served) continue;
      const first = last.served === 0;
      if (stand!.serves === 'egg') {
        if (first) hear({ name: 'crack', after: CRACK });
        continue;
      }
      if (first || Math.random() < SCOOPS) hear({ name: 'scoop' });
      if (first) hear({ name: 'mm', after: TASTE });
    }
    this.known = known;
    return out;
  }
}
