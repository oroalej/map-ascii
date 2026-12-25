import type { DialogueChoice, EmojiMood, EmojiSubject } from '@atlas/shared';
import { DialogueSelector, type DialogueContext } from '../dialogue';
import type { EmojiCue } from '../emoji';
import { MOMENTS, type SpeechCue } from '../moments';
import { between, hashString, random } from '../random';
import type { VisibleAgent } from '../simulate';
import type { LotWorld } from './types';

export const LOT_BUBBLES = {
  /** How long one shows, s. */
  lasts: [2.5, 3.5],
  /** How long after one the next may come, s: from whoever it is, so that there is one at a time over
   * all the lots, and from the same one. */
  between: 5,
  again: 15,
  /** The same for what is said aloud, which is never more than one line at a time. */
  words: { between: 4, again: 12 },
} as const;

/**
 * What is said at a lot (the pack's dialogue): there is no room, or a car backs up; and by those who
 * came in one as they walk away from it, back to it, and back with what they bought.
 */
export type LotLine =
  'parking-full' | 'parking-guide' | 'parking-in' | 'parking-out' | 'parking-bags';

const SEED = hashString('parking-lots');
type Shows<Cue> = { cue: Cue; until: number };

/** What those at a parking lot feel and say, each for a moment and never all at once. */
export class LotBubbles {
  private moods = new Map<object, Shows<EmojiCue>>();
  private line?: Shows<SpeechCue> & { owner: object };
  /** When each last felt something, or said it. */
  private felt = new WeakMap<object, number>();
  private said = new WeakMap<object, number>();
  private latest = -Infinity;
  private serial = 0;
  private rng = random(SEED);
  private words?: { of: readonly DialogueChoice[]; selector: DialogueSelector };

  constructor(private readonly world?: Pick<LotWorld, 'talk'>) {}

  /** Someone at the wheel, or on foot, feels something; most of the time nobody sees. */
  feels(driver: object, mood: EmojiMood, clock: number, subject: EmojiSubject = 'driver'): void {
    if (this.world?.talk?.().emoji === false) return;
    if (clock < this.latest + LOT_BUBBLES.between) return;
    if (clock < (this.felt.get(driver) ?? -Infinity) + LOT_BUBBLES.again) return;
    for (const [owner, { until }] of this.moods) if (until <= clock) this.moods.delete(owner);
    this.latest = clock;
    this.felt.set(driver, clock);
    const cue = { id: `lot/${subject}/${++this.serial}`, subject, mood };
    this.moods.set(driver, { cue, until: clock + between(this.rng, LOT_BUBBLES.lasts) });
  }

  /** Someone on foot says a line of this kind, if the city has one and nobody else just spoke. */
  says(owner: object, profile: LotLine, clock: number, minutes = 720): boolean {
    const { dialogue, periods } = this.world?.talk?.() ?? {};
    if (!dialogue?.length) return false;
    const { words } = LOT_BUBBLES;
    if (this.line && clock < this.line.until + words.between) return false;
    if (clock < (this.said.get(owner) ?? -Infinity) + words.again) return false;
    if (this.words?.of !== dialogue)
      this.words = { of: dialogue, selector: new DialogueSelector(SEED, dialogue, periods) };
    const context: DialogueContext = {
      ...{ minutes, rain: 0, wind: 0, figures: ['adult'] },
      ...{ profiles: [profile], delivery: 'utterance' },
    };
    const entry = this.words.selector.choose('talk', context, [owner]);
    if (!entry) return false;
    this.said.set(owner, clock);
    const cue = { id: `lot/${++this.serial}`, exchangeId: entry.id, line: 0, member: 0 };
    this.line = { owner, cue, until: clock + (entry.seconds ?? MOMENTS.scene.turn) };
    return true;
  }

  /** Puts what they feel or say now, if anything, on how they are shown. */
  dress(owner: object, agent: VisibleAgent, clock: number): void {
    const { line } = this;
    if (line?.owner === owner && clock < line.until) agent.speech = line.cue;
    const mood = this.moods.get(owner);
    if (mood && !agent.speech && clock < mood.until) agent.emoji ??= mood.cue;
  }

  /** Who feels it goes on as another object: a car that has just parked, or drives off. */
  pass(from: object, to: object): void {
    const mood = this.moods.get(from),
      felt = this.felt.get(from);
    this.moods.delete(from);
    if (mood) this.moods.set(to, mood);
    if (felt !== undefined) this.felt.set(to, felt);
  }

  clear(): void {
    this.moods.clear();
    this.line = this.words = undefined;
    this.felt = new WeakMap();
    this.said = new WeakMap();
    this.latest = -Infinity;
    this.rng = random(SEED);
  }
}
