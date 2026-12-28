/**
 * What the crowds say and show (SPEC.md §4 "Crowds"): one of them now and then, by what they are at
 * right now. They are only drawn, so nobody else speaks for them, nor answers when they are clicked.
 */
import type { CrowdMoment, DialogueWork, EmojiMood } from '@atlas/shared';
import { between } from '../../math';
import type { EmojiMemory } from '../emoji';
import { EventTaps } from '../event-taps';
import type { MomentOptions } from '../moments-host';
import { takesIt, type Patience } from '../pokes';
import { random } from '../random';
import type { TapReply, TapTarget } from '../tap';
import type { VisibleAgent } from '../visible-agent';
import { worksLines } from '../works-cues';
import type { CrowdScene } from './afoot';

export const CROWD_CUES = {
  /** So many of them have a bubble at once, for so long, s, and it is so long until the next, s. */
  most: 2,
  lasts: 2.8,
  every: [2.5, 6],
  /** How often it is a line of the city's own, where there is one. */
  says: 0.45,
  /** So many in view speak or show how they are, others counted, before one of them does not. */
  speeches: 2,
  emojis: 3,
  answers: 2.5,
  /** The lamps lie in the river once the sun is so low, degrees. */
  lit: -4,
} as const;
const SALT = 0x6375_6573;

/** What somebody is at. `curb`: waits to cross; `late`: runs over; `soaked`: runs in the
 * rain; `bought`: has something from the market already; `view`: has stopped to look at the river. */
export type Doing =
  | Exclude<CrowdScene, 'crossing' | 'train'>
  | 'platform'
  | 'arrives'
  | 'boards'
  | 'curb'
  | 'late'
  | 'soaked'
  | 'cover'
  | 'cab'
  | 'shops'
  | 'haggles'
  | 'bought'
  | 'view';
const FEELS: Partial<
  Record<Doing, { moods: readonly EmojiMood[]; line?: CrowdMoment; lit?: CrowdMoment }>
> = {
  work: { moods: ['sleepy', 'coffee', 'rushing', 'phone'] },
  school: { moods: ['study', 'playful', 'sleepy'] },
  home: { moods: ['tired', 'hungry', 'relaxed'] },
  freed: { moods: ['party', 'happy', 'playful', 'hungry'] },
  stroll: { moods: ['happy', 'curious', 'hungry'] },
  view: { moods: ['photo', 'relaxed', 'love', 'windy'], line: 'at-river', lit: 'at-river-lit' },
  mass: { moods: ['angelic', 'hungry', 'happy'], line: 'after-mass' },
  platform: { moods: ['bored', 'phone', 'impatient'] },
  arrives: { moods: ['happy', 'phone', 'tired'], line: 'got-off' },
  boards: { moods: ['rushing'] },
  line: { moods: ['impatient', 'bored'], line: 'next-ride' },
  curb: { moods: ['impatient', 'bored', 'phone'] },
  late: { moods: ['rushing'] },
  soaked: { moods: ['rained', 'rushing'] },
  cover: { moods: ['rained', 'bored'], line: 'under-cover' },
  cab: { moods: ['calling'] },
  shops: { moods: ['curious', 'hungry', 'confused'] },
  haggles: { moods: ['pray', 'sideeye', 'playful'], line: 'haggles' },
  bought: { moods: ['happy', 'thumbs', 'yummy'], line: 'bought' },
};

/** One of those in view, and what they are at if they may have a bubble for it. */
export type Shown = {
  owner: object;
  agent: VisibleAgent;
  doing?: Doing | undefined;
  /** The end of their route that they call out (route-calls.ts). */
  bound?: string | undefined;
};
const boundFor = (bound: string | undefined, mood: EmojiMood) =>
  bound && mood === 'calling' ? { bound } : {};
type Bubble = { owner: object; until: number; cue: Pick<VisibleAgent, 'speech' | 'emoji'> };

export class CrowdCues {
  private readonly lines: ReturnType<typeof worksLines>;
  private readonly taps: EventTaps;
  private readonly rng = random(SALT);
  private bubbles: Bubble[] = [];
  private next = 0;
  private count = 0;
  private seen: ReadonlySet<object> = new Set();

  constructor(
    options: MomentOptions | undefined,
    memory: EmojiMemory,
    private readonly emoji: boolean,
  ) {
    this.lines = worksLines(options?.enabled === false ? [] : options?.dialogue);
    this.taps = new EventTaps('crowds', options, memory, emoji);
  }

  /** `others`: whoever else is in view; `sun`: how high it stands, degrees. */
  show(shown: readonly Shown[], others: readonly VisibleAgent[], clock: number, sun = 90) {
    const all = new Map(shown.map((one) => [one.owner, one]));
    this.seen = new Set(all.keys());
    this.bubbles = this.bubbles.filter(({ owner, until }) => clock < until && all.has(owner));
    let [speeches, emojis] = [0, 0];
    for (const { speech, emoji } of others) {
      speeches += +!!speech;
      emojis += +!!emoji;
    }
    const free = speeches < CROWD_CUES.speeches || emojis < CROWD_CUES.emojis;
    if (clock >= this.next && free && this.bubbles.length < CROWD_CUES.most) {
      this.next = clock + between(CROWD_CUES.every, this.rng());
      const bubble = this.bubbleFor(shown, speeches < CROWD_CUES.speeches, clock, sun);
      if (bubble) this.bubbles.push(bubble);
    } else if (this.next > clock + CROWD_CUES.every[1]) this.next = clock;
    for (const { owner, cue } of this.bubbles) Object.assign(all.get(owner)!.agent, cue);
    for (const { owner, agent } of shown)
      if (agent.kind === 'person') this.taps.attach(owner, agent);
  }

  /** Any of what they are at is as likely as any other, however many are at it. */
  private bubbleFor(
    shown: readonly Shown[],
    room: boolean,
    clock: number,
    sun: number,
  ): Bubble | undefined {
    const oneOf = <T>(of: readonly T[]) => of[Math.floor(this.rng() * of.length)];
    const quiet = shown.filter(
      ({ owner, doing }) => doing && !this.bubbles.some((one) => one.owner === owner),
    );
    const doing = oneOf([...new Set(quiet.map((one) => one.doing))]);
    const who = oneOf(quiet.filter((one) => one.doing === doing)),
      feels = doing && FEELS[doing];
    if (!who || !feels) return;
    const id = `crowds:${this.count++}`,
      at = feels.lit && sun < CROWD_CUES.lit && this.rng() < 0.5 ? feels.lit : feels.line,
      line = at && oneOf(this.lines.get(at satisfies DialogueWork) ?? []);
    if (line && room && this.rng() < CROWD_CUES.says) {
      const speech = { id, exchangeId: line.id, line: 0 };
      return {
        owner: who.owner,
        until: clock + (line.seconds ?? CROWD_CUES.lasts),
        cue: { speech },
      };
    }
    if (!this.emoji) return;
    const subject = doing === 'cab' ? 'driver' : 'person',
      mood = oneOf(feels.moods)!,
      emoji = { id, subject, mood, event: true, ...boundFor(who.bound, mood) } as const;
    return { owner: who.owner, until: clock + CROWD_CUES.lasts, cue: { emoji } };
  }

  /** What one of them makes of a click, if it was on one of them. */
  tapped(
    target: TapTarget,
    clock: number,
    minutes: number,
    patience: Patience,
  ): TapReply | undefined {
    const { owner, agent } = target;
    if (!this.seen.has(owner)) return;
    this.bubbles = this.bubbles.filter((one) => one.owner !== owner);
    if (agent.kind === 'person') return this.taps.answer(target, clock, minutes, patience);
    // Whoever waits for passengers takes it for one, the first time.
    const { mood, temper } = takesIt('driver', patience.poke(owner, clock)),
      reply = { mood: temper ? mood : 'calling', temper } satisfies TapReply;
    if (this.emoji)
      this.bubbles.push({
        owner,
        until: clock + CROWD_CUES.answers,
        cue: {
          emoji: { id: `crowds:${this.count++}`, subject: 'driver', mood: reply.mood, poke: true },
        },
      });
    return reply;
  }
  /** Something happened near one of them. */
  react(owner: object, clock: number, mood: EmojiMood, duration: number) {
    if (this.seen.has(owner)) this.taps.react(owner, clock, mood, duration);
  }
  step(dt: number, zoom: number, clock: number) {
    if (!this.taps.idle) this.taps.step(dt, zoom, clock, this.seen);
  }
  clear() {
    this.taps.clear();
    this.bubbles = [];
    this.seen = new Set();
  }
}
