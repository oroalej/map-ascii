/**
 * What is heard of a wheel in a pothole (life/potholes.ts): the splash of a full one, and the thump of
 * a dry one. The simulation knows of them; here each is only heard once.
 */
import type { Troop, Wild, WildCue, WildScene } from './scene';

/** A hit first seen so long after it, s, is past: whoever looks or zooms there now has missed it. */
const PAST = 0.5;
/** They are remembered for longer than the simulation shows them (`POTHOLES.hit`), s. */
const KEPT = 3;
const NOTHING: Wild = {};

export class HoleSounds implements Troop {
  readonly today = true;
  /** When each hit was that has been dealt with, by its hole and that time. */
  private readonly known = new Map<string, number>();

  update({ agents, drawn }: WildScene): Wild {
    const { known } = this;
    if (drawn === undefined) {
      known.clear();
      return NOTHING;
    }
    // Also those that are yet to come, when the simulation has begun anew.
    for (const [key, at] of known) if (Math.abs(drawn - at) > KEPT) known.delete(key);
    let cues: WildCue[] | undefined;
    for (const { works, drawSeed = 0, lng, lat } of agents) {
      const hit = works?.kind === 'pothole' ? works.hit : undefined;
      // It is known a moment before the wheel that is drawn gets there (life/glide.ts).
      if (!hit || hit.at > drawn) continue;
      const key = `${drawSeed}/${hit.at}`;
      if (known.has(key)) continue;
      known.set(key, hit.at);
      if (drawn - hit.at > PAST) continue;
      // Only what throws water is a splash, however much stands in it.
      (cues ??= []).push({ kind: hit.reach > 0 ? 'puddle' : 'jolt', id: drawSeed, lng, lat });
    }
    return cues ? { cues } : NOTHING;
  }
  clear() {
    this.known.clear();
  }
}
