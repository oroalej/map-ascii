/**
 * What the people of Christmas say and feel: the answer to a click at once, and now and then somebody by
 * himself. The pack has the words (`FestiveTopic`), so here is only who, where and about what.
 */
import type { EmojiMood, FestiveTopic } from '@atlas/shared';
import { sample } from '../../life/exhaust';
import type { FestiveBubble } from '../bubbles';
import type { LngLat } from '../types';

/** What somebody has in mind: one of the pack's lines on a topic, the `turn`th if it is told, or a mood. */
export type Mind = FestiveTopic | { topic: FestiveTopic; turn: number } | { mood: EmojiMood };
/** Somebody on the screen, and what he might come out with. */
type Voice = { at: LngLat; minds: readonly Mind[] };
type Said = { bubble: FestiveBubble; from: number };

/** How long each shows, and how often somebody speaks up by himself, s. */
const SHOWS = 3.6,
  EVERY = 8;

export class Voices {
  private said: Said[] = [];
  private around: Voice[] = [];
  private turn = -1;
  private count = 0;

  /** A new picture, with others in it. */
  open() {
    this.around = [];
  }
  /** Somebody who is in it. */
  add(at: LngLat, ...minds: Mind[]) {
    this.around.push({ at, minds });
  }

  /** Somebody says it at a time, the `turn`th line that there is on it. */
  say(at: LngLat, mind: Mind, from: number, turn = Math.floor(from), own = false) {
    const id = `christmas/${this.count++}`;
    const says = typeof mind === 'string' ? { id, at, topic: mind, turn } : { id, at, ...mind };
    const bubble = own ? { ...says, own } : says;
    this.said.push({ bubble, from });
  }

  /** What shows now, the newest first. */
  tell(time: number): FestiveBubble[] {
    const turn = Math.floor(time / EVERY);
    if (turn !== this.turn && this.around.length) {
      this.turn = turn;
      const pick = (tag: number, of: number) => Math.floor(sample(turn & 0xffff, tag, 43) * of);
      const { at, minds } = this.around[pick(1, this.around.length)]!;
      // Not while an answer is still to be read.
      if (!this.said.some(({ from }) => time - from < SHOWS))
        this.say(at, minds[pick(2, minds.length)]!, time, turn, true);
    }
    this.said = this.said.filter(({ from }) => time < from + SHOWS && time > from - 60);
    return this.said.filter(({ from }) => time >= from).map(({ bubble }) => bubble).reverse(); // prettier-ignore
  }

  clear() {
    this.said = [];
    this.around = [];
    this.turn = -1;
  }
}
