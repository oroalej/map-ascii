import { emojiGlyph, Fresh, type MoodWords, type SpokenLine, type Voices } from '@atlas/shared';
import type { EmojiInView, SpeechInView } from '@atlas/renderer';

/** What a bubble says: words, an emoji, or both. */
export type Said = { line?: SpokenLine; glyph?: string; move?: string; tone?: 'loud' | 'soft' };

export const VOICE = {
  /** How often a mood is put into words, where it has some, and more often if it answers a click. */
  words: 0.5,
  asked: 0.7,
  /** How often those words come with the emoji too. */
  both: 0.6,
  /** How often what somebody says ends in an emoji. */
  flair: 0.35,
  /** The words of a mood gathered for so many kinds of people are kept. */
  kinds: 400,
} as const;

/**
 * Finds the words and the emoji for what the simulation has someone say or feel. It picks at random,
 * and not what has been said or shown lately, over whomever, while there is something else.
 */
export class Voice {
  private readonly fresh: Fresh;
  private readonly pools = new Map<string, SpokenLine[]>();
  constructor(
    private readonly voices: Voices | undefined,
    private readonly native: string,
    private readonly random: () => number = Math.random,
  ) {
    this.fresh = new Fresh(random);
  }
  /** One wording of that turn, or nothing before the words have loaded. */
  says({ id, exchangeId, line }: Pick<SpeechInView, 'id' | 'exchangeId' | 'line'>) {
    const wordings = this.voices?.lines[exchangeId]?.[line];
    const words = wordings && this.pickLine(wordings);
    if (!words) return;
    const said: Said = { line: words };
    const text = words[this.native] ?? '';
    if (/^(peddler|event):/.test(id) || text.endsWith('!!')) said.tone = 'loud';
    else if (/(\.\.\.|…)$/.test(text)) said.tone = 'soft';
    const flair = this.voices?.flair[exchangeId];
    if (flair && this.random() < VOICE.flair) said.glyph = this.fresh.pick(flair, (g) => g);
    return said;
  }
  /** A mood as an emoji, as words (only `spoken`), or as both. */
  feels(cue: Omit<EmojiInView, 'point' | 'id'>, spoken: boolean): Said {
    const { voices } = this;
    const { subject, mood } = cue;
    const glyphs = voices?.own[subject]?.[mood] ?? voices?.emoji[mood];
    const move = voices?.moves[mood];
    const said: Said = move ? { move } : {};
    if (spoken && this.random() < (cue.poke ? VOICE.asked : VOICE.words)) {
      const line = this.pickLine(this.wordsOf(cue));
      if (line) {
        said.line = line;
        if (this.random() >= VOICE.both) return said;
      }
    }
    said.glyph = (glyphs && this.fresh.pick(glyphs, (glyph) => glyph)) ?? emojiGlyph(subject, mood);
    return said;
  }
  private pickLine(lines: readonly SpokenLine[]) {
    return this.fresh.pick(lines, (line) => line[this.native] ?? line.en ?? '');
  }
  private wordsOf({ subject, mood, figure, ride }: Omit<EmojiInView, 'point' | 'id'>) {
    const key = `${subject}/${mood}/${figure ?? ''}/${ride ?? ''}`;
    let pool = this.pools.get(key);
    if (!pool) {
      const fits = (set: MoodWords) =>
        set.moods.includes(mood) &&
        set.subjects.includes(subject) &&
        (!set.figure || set.figure === figure) &&
        (!set.rides || set.rides.some((one) => one === ride));
      pool = (this.voices?.words ?? []).filter(fits).flatMap((set) => set.lines);
      if (this.pools.size >= VOICE.kinds) this.pools.clear();
      this.pools.set(key, pool);
    }
    return pool;
  }
}
