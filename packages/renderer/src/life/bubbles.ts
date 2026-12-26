/** What those say or show who are at work off the streets (landfill/, depot/, building-ground/): one bubble each, for a moment. */
import type { DialogueChoice, DialogueWork, EmojiMood } from '@atlas/shared';
import { hashString, sample } from './random';
import type { VisibleAgent } from './visible-agent';

/** How long one shows, s. */
const LASTS = 2.8;
/** What there is to say, by what it is about, and whether the visitor has emoji on. */
export type Talk = {
  lines: ReadonlyMap<DialogueWork, readonly DialogueChoice[]>;
  emoji: boolean;
};

export class Bubbles {
  private readonly shown = new Map<object, { id: string; mood: EmojiMood; says?: DialogueWork; poke?: true; until: number }>(); // prettier-ignore
  constructor(private readonly place: string) {}

  give(owner: object, time: number, mood: EmojiMood, says?: DialogueWork, poke?: true) {
    const id = `${this.place}/${Math.round(time * 10)}`;
    this.shown.set(owner, { id, mood, until: time + LASTS, ...(says && { says }), ...(poke && { poke }) }); // prettier-ignore
  }
  /** Forgets those that are over. */
  pass(time: number) {
    for (const [owner, { until }] of this.shown) if (time > until) this.shown.delete(owner);
  }
  /** Gives somebody theirs, a line if there is one. */
  dress(owner: object, agent: VisibleAgent, talk: Talk | undefined) {
    const bubble = this.shown.get(owner);
    if (!bubble || !talk) return;
    const { id, mood, says, poke } = bubble;
    const all = (says && talk.lines.get(says)) ?? [];
    const line = all[Math.floor(sample(hashString(id), 0, 13) * all.length)];
    if (line) agent.speech = { id, exchangeId: line.id, line: 0 };
    else if (talk.emoji) agent.emoji = { id, subject: 'driver', mood, event: true, ...(poke && { poke }) }; // prettier-ignore
  }
  clear() {
    this.shown.clear();
  }
}
