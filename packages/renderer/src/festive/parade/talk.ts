/** What is said and felt at a parade: the answer to a click, and now and then somebody at the rope. */
import type { EmojiMood, StreetRoute } from '@atlas/shared';
import { sample } from '../../life/random';
import type { BubbleTopic, FestiveBubble } from '../bubbles';
import type { FestiveFrame, LngLat } from '../types';
import { nearest, placeOn, viewOn } from './where';

/** How long one shows, and how often somebody speaks up by themselves, s. */
const LASTS = 3.4,
  EVERY = 9;
/** How far behind the rope they stand, m, and how far from here their parade may be. */
const BEHIND = 2,
  NEAR = 40;
const MOODS: readonly EmojiMood[] = ['photo', 'festive', 'wave', 'music', 'happy', 'thumbs'];

type Says = { mood: EmojiMood } | { topic: BubbleTopic };

export class Talk {
  private said: { from: number; bubble: FestiveBubble }[] = [];
  private turn = 0;
  private own: { turn: number; bubble: FestiveBubble | undefined } = {
    turn: -1,
    bubble: undefined,
  };

  say(at: LngLat, from: number, says: Says) {
    const id = `parade/${++this.turn}`;
    this.said.unshift({ from, bubble: { id, at, ...says, turn: this.turn } });
  }

  /** The answers first; `front` and `tail`: from where to where the parade is, m along. */
  bubbles(frame: FestiveFrame, route: StreetRoute, front: number, tail: number): FestiveBubble[] {
    const { time } = frame;
    this.said = this.said.filter(({ from }) => time < from + LASTS);
    const out = this.said.filter(({ from }) => time >= from).map(({ bubble }) => bubble);
    const turn = Math.floor(time / EVERY);
    // Chosen once, so it stays with whoever says it while the map moves.
    if (this.own.turn !== turn)
      this.own = { turn, bubble: atRope(frame, route, front, tail, turn) };
    if (this.own.bubble && time % EVERY < LASTS && !out.length) out.push(this.own.bubble);
    return out;
  }

  clear() {
    this.said = [];
    this.own = { turn: -1, bubble: undefined };
  }
}

/** Somebody on the screen who watches the parade go by, if it does. */
function atRope(
  { bounds }: FestiveFrame,
  route: StreetRoute,
  front: number,
  tail: number,
  turn: number,
): FestiveBubble | undefined {
  const view = viewOn(route, bounds);
  const s = view.s + (2 * sample(turn, 1, 81) - 1) * 0.7 * view.reach;
  if (s < 0 || s > route.length_m || s > front + NEAR || s < tail) return undefined;
  const { half, verge } = nearest(route, placeOn(route, s));
  const roomy = (['left', 'right'] as const).filter((side) => (verge?.[side] ?? 0) > BEHIND);
  const side = roomy[Math.floor(sample(turn, 2, 81) * roomy.length)];
  if (!side) return undefined;
  const at = placeOn(route, s, (half + BEHIND) * (side === 'left' ? 1 : -1));
  const id = `parade/rope/${turn}`;
  return turn & 1
    ? { id, at, own: true, topic: 'parade', turn: turn >> 1 }
    : { id, at, own: true, mood: MOODS[Math.floor(sample(turn, 3, 81) * MOODS.length)]! };
}
