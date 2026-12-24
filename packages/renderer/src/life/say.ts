/**
 * What those who are out at something (life/outings.ts) make of it: a mood in a bubble over them, or a
 * line of the city's catalog that belongs to the scene they are in. Whoever isn't out, or is held by
 * the visitor, shows nothing; and a mood waits for a while until they have said what they say.
 */
import type { DialogueAct, DialogueProfile, EmojiMood } from '@atlas/shared';
import type { Outings, OutingState } from './outings';
import type { Mover, TileLife } from './simulate';

/** How long a mood shows, s; and the time of day for lines that go by none, min. */
const MOOD = 2.5;
const NOON = 720;
/** Said at any other time these have words that make no sense here: an "Okay, text me!" for a car that runs. */
const FACES: ReadonlySet<EmojiMood> = new Set(['thumbs', 'sorry', 'wave']);

export class Voices {
  /** `clock` is what bubbles go by, s. */
  constructor(
    private readonly outings: Pick<Outings, 'whoIs'>,
    private readonly clock: () => number,
  ) {}

  private free(how: OutingState) {
    return how.held ? undefined : this.outings.whoIs(how);
  }
  /** Shows a mood over one who is out, so many s from now. */
  feels(how: OutingState, mood: EmojiMood, delay = 0) {
    const who = this.free(how);
    who?.life.requestEmoji(
      who.person,
      'person',
      mood,
      this.clock(),
      MOOD,
      delay,
      5,
      FACES.has(mood),
    );
  }
  /** Shows one over whoever is at the wheel, in the place of what shows there. */
  drives(life: TileLife, m: Mover, mood: EmojiMood, delay = 0) {
    life.emoji.release(m);
    life.requestEmoji(m, 'driver', mood, this.clock(), MOOD, delay);
  }
  /**
   * Has one who is out say the line of a scene for what they are at; they break it off when they turn
   * back. Where the city has no such line, or they have only just spoken, a mood has to do.
   */
  says(
    how: OutingState,
    line: { profile: DialogueProfile; act?: DialogueAct },
    otherwise: EmojiMood,
  ) {
    const who = this.free(how);
    if (!who) return;
    const { sceneHost } = who.life.momentHost;
    const lasts = () => how.state === 'going' || how.state === 'there';
    const { profile, act } = line;
    if (!sceneHost.request(who.person, this.clock(), NOON, profile, { ...(act && { act }), lasts }))
      this.feels(how, otherwise);
  }
  /** They break off what they say or show: it is over. */
  hush(how: OutingState) {
    const who = this.free(how);
    if (!who) return;
    who.life.momentHost.scenes.quiet(who.person);
    who.life.emoji.release(who.person);
  }
}
