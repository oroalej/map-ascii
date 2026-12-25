/** What the people of a fiesta say and feel (bubbles.ts): on a click at once, and now and then unasked. */
import type { EmojiMood } from '@atlas/shared';
import type { BubbleTopic, FestiveBubble } from '../bubbles';
import type { LngLat } from '../types';

/** How long a bubble stays, when a mood follows the words, and how often one comes unasked, s. */
export const STAYS = 3.6;
const FOLLOWS = 0.7,
  EVERY = 11;

export type Voices = {
  id: string;
  topic: BubbleTopic;
  moods: readonly EmojiMood[];
  /** Where whoever is spoken for is, and where others of them are. */
  at: LngLat;
  others: LngLat;
};
/** `tapped`: when somebody last clicked on them, s. */
export function says(
  { id, topic, moods, at, others }: Voices,
  time: number,
  tapped?: number,
): FestiveBubble[] {
  // prettier-ignore
  const moodOf = (turn: number) => moods[turn % moods.length]!;
  const age = tapped === undefined ? Infinity : time - tapped;
  if (age < STAYS) {
    const turn = Math.floor(tapped!);
    const words = { id: `${id}/${tapped}`, at, topic, turn };
    const mood = { id: `${id}/${tapped}/mood`, at: others, mood: moodOf(turn) };
    return age < FOLLOWS ? [words] : [words, mood];
  }
  // Not all of them at the same moment.
  const own = time / EVERY + (id.length % 7) / 7;
  const turn = Math.floor(own);
  if ((own - turn) * EVERY > STAYS) return [];
  return [{ id: `${id}/${turn}`, own: true, ...(turn & 1 ? { at: others, mood: moodOf(turn >> 1) } : { at, topic, turn: turn >> 1 }) }]; // prettier-ignore
}
