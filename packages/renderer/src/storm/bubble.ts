import type { EmojiMood } from '@atlas/shared';
import type { Touch } from '../touch/touches';

/**
 * A mood over a place, between so many and so many s from now, in the stead of what `key` showed. A
 * thumbs up comes without words: those there are agree with somebody, and here a job is done.
 */
export const bubbleOver = (
  at: Touch['at'],
  mood: EmojiMood,
  [from, to]: readonly [number, number],
  key: string,
): Touch => ({
  at,
  seconds: to,
  layer: 'over',
  key,
  bubble: { mood, from, to, up: 2, ...(mood === 'thumbs' && { wordless: true }) },
});
