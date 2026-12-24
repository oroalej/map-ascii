/**
 * Tap-only presentation for whoever is only drawn: regenerated event actors, and the crews of the
 * street works (life/works-cues.ts). No physical actors are created.
 */
import type { DialogueOccasion, DialogueProfile, EmojiMood } from '@atlas/shared';
import { type EmojiMemory, EmojiObserver } from './emoji';
import { SceneSpeech } from './scene-speech';
import { ASKED } from './scene-speech-host';
import { MOMENTS } from './moments';
import type { MomentOptions } from './moments-host';
import type { LifeEnv, VisibleAgent } from './simulate';
import { TapReactions, type TapReply, type TapTarget } from './tap';
import { takesIt, type Patience } from './pokes';
import { eventCheers } from './event-cues';

export class EventTaps {
  private readonly speech: SceneSpeech;
  private readonly emoji: EmojiObserver;
  private readonly reactions = new TapReactions();
  private readonly owners = new Map<object, number>();
  private readonly greeted = new WeakMap<object, number>();
  get idle() {
    return this.owners.size === 0 && this.speech.size === 0 && this.reactions.size === 0;
  }
  constructor(
    readonly scope: string,
    private readonly options: MomentOptions | undefined,
    memory: EmojiMemory,
    emojiEnabled: boolean,
    occasion?: DialogueOccasion,
  ) {
    const choices = options?.dialogue ?? [];
    const cheerId = occasion && eventCheers(choices)[occasion][0];
    // A pack's first cheer for this occasion supplies requested and ambient chants.
    // Adapt it only in this tap-only host, retaining its authored id and spoken text.
    const cheer = choices.some((choice) => choice.profile === 'procession-cheer')
      ? undefined
      : choices.find((choice) => choice.id === cheerId);
    this.speech = new SceneSpeech(
      0,
      choices.map((choice) =>
        choice === cheer
          ? { ...choice, kind: 'talk', profile: 'procession-cheer', conditions: undefined }
          : choice,
      ),
      options?.periods,
      options?.memory,
    );
    this.emoji = new EmojiObserver(0, 1, { memory, enabled: emojiEnabled });
  }
  /** Greets the visitor back, or shows that they have had enough of it. */
  answer(target: TapTarget, clock: number, minutes: number, patience: Patience): TapReply {
    const figure = target.agent.people?.[0]?.figure === 'child' ? 'child' : 'adult';
    const reply = takesIt(figure, patience.poke(target.owner, clock));
    const speaks = !reply.temper && this.request(target, clock, minutes);
    this.react(target.owner, clock, reply.mood, 2.5, !speaks);
    return reply;
  }
  private remember(owner: object, clock: number) {
    if (!this.owners.has(owner) && this.owners.size >= 32) return false;
    this.owners.set(owner, clock);
    return true;
  }
  request(
    target: TapTarget,
    clock: number,
    minutes: number,
    profile: DialogueProfile | readonly DialogueProfile[] = ASKED,
  ) {
    if (
      this.options?.enabled === false ||
      clock - (this.greeted.get(target.owner) ?? -Infinity) < 5 ||
      !this.remember(target.owner, clock)
    )
      return false;
    const admitted = this.speech.admit(
      {
        key: {},
        requested: true,
        speakers: [
          { owner: target.owner, member: 0, figure: target.agent.people?.[0]?.figure ?? 'adult' },
        ],
        profiles: [profile].flat(),
        context: { minutes, rain: 0, wind: 0, delivery: 'utterance', figures: [] },
        valid: () => this.owners.has(target.owner),
        stationary: () => false,
      },
      MOMENTS.scene.capacity,
    );
    if (admitted) this.greeted.set(target.owner, clock);
    return admitted;
  }
  /** With `poke` it shows at once, and they break off what they were asked to say. */
  react(owner: object, clock: number, mood: EmojiMood, duration = 3, poke = false) {
    if (!this.remember(owner, clock)) return;
    if (poke) this.speech.quiet(owner);
    this.reactions.add(
      {
        owner,
        subject: 'person',
        mood,
        duration,
        eligible: true,
        speaking: false,
        ...(poke && { poke }),
        expires: clock + 8,
      },
      clock,
    );
  }
  step(dt: number, zoom: number, clock: number, visible: ReadonlySet<object>) {
    const allowed = zoom >= MOMENTS.zoom;
    this.speech.step(dt, allowed, clock);
    for (const [owner, at] of this.owners) {
      const track = this.emoji.memory.get(owner);
      if (track) {
        track.eligible = visible.has(owner);
        track.speaking = this.speech.voiceActive(owner);
      }
      if (
        !visible.has(owner) ||
        (clock - at > 8 && !this.speech.busy(owner) && !this.emoji.cue(owner))
      ) {
        this.emoji.release(owner);
        this.owners.delete(owner);
      }
    }
    if (!allowed) this.reactions.clear();
    const requests = this.reactions.drain(
      clock,
      (owner) => visible.has(owner),
      (owner) => this.speech.voiceActive(owner),
    );
    this.emoji.step(
      dt,
      zoom,
      { clock, emojiTime: { clock, dt } } as LifeEnv,
      [],
      [],
      [],
      [],
      [],
      requests,
    );
  }
  attach(owner: object, agent: VisibleAgent) {
    const speech = this.speech.speech(owner),
      emoji = this.emoji.cue(owner);
    if (speech) {
      agent.speech = speech;
      delete agent.emoji;
    } else if (emoji) {
      agent.emoji = emoji;
      delete agent.speech;
    }
  }
  clear() {
    this.speech.clear();
    this.emoji.dispose();
    this.reactions.clear();
    this.owners.clear();
  }
}
