/** What the people of events and seasons say, and what they feel: bubbles over the map, like everybody's. */
import type { DialogueChoice, DialogueOccasion, EmojiMood, FestiveTopic } from '@atlas/shared';
import type { LngLat } from './types';

export type BubbleTopic = DialogueOccasion | FestiveTopic;

/** One of the pack's lines on a topic, the `turn`th of them, or a mood. */
export type FestiveBubble = {
  /** Its own for as long as it shows: another line has another. */
  id: string;
  at: LngLat;
  /** While there is one of these, the others wait: all of a town counts the last seconds. */
  first?: boolean;
  /** Nobody asked them: they speak up by themselves, and in the rain now and then of that (weather.ts). */
  own?: boolean;
} & ({ topic: BubbleTopic; turn: number } | { mood: EmojiMood });

/** The same, as it goes to the app: over a place, with a line's `exchangeId` or a mood. */
export type ToldBubble = { id: string; at: LngLat } & (
  { exchangeId: string } | { mood: EmojiMood }
);

/** More at once would hide the picture. */
export const BUBBLES = 5;

/** The ids of the pack's lines on each topic. */
export function linesByTopic(choices: readonly DialogueChoice[] | undefined) {
  const out = new Map<BubbleTopic, string[]>();
  for (const { id, conditions } of choices ?? [])
    for (const topic of [...(conditions?.occasions ?? []), ...(conditions?.festive ?? [])]) {
      const lines = out.get(topic);
      if (lines) lines.push(id);
      else out.set(topic, [id]);
    }
  return out;
}

/** What shows of them: on the screen, and not too many. A topic the pack has no line on is silent. */
export function tellBubbles(
  bubbles: readonly FestiveBubble[],
  lines: ReturnType<typeof linesByTopic>,
  [west, south, east, north]: readonly [number, number, number, number],
): ToldBubble[] {
  const out: ToldBubble[] = [];
  const first = bubbles.filter((bubble) => bubble.first);
  for (const bubble of first.length ? first : bubbles) {
    const { id, at } = bubble;
    if (at[0] < west || at[0] > east || at[1] < south || at[1] > north) continue;
    if ('mood' in bubble) out.push({ id, at, mood: bubble.mood });
    else {
      const said = lines.get(bubble.topic);
      if (said) out.push({ id, at, exchangeId: said[Math.abs(bubble.turn) % said.length]! });
    }
    if (out.length === BUBBLES) break;
  }
  return out;
}
