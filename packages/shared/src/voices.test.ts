import { describe, expect, it } from 'vitest';
import { DialogueClouds, dialogueCatalog, DialogueConditions, DialogueProfile } from './dialogue';
import { EMOJI_MOODS, EMOJI_SUBJECTS, emojiGlyph } from './emoji';
import { MOUNTAIN_RAIN } from './mountain';
import { moodWords, voicesOf, type SpokenLine } from './voices';

const line = (bcl: string): SpokenLine => ({ en: `${bcl} (en)`, bcl, fil: `${bcl} (fil)` });
const sources = [{ title: 'Original composition' }];
const languages = ['bcl', 'fil'];

describe('the emoji of the moods', () => {
  const { emoji, own, moves } = voicesOf(undefined, undefined);
  const lists = [
    ...EMOJI_MOODS.map((mood) => ['person', mood, emoji[mood]] as const),
    ...EMOJI_SUBJECTS.flatMap((subject) =>
      EMOJI_MOODS.flatMap((mood) => {
        const list = own[subject]?.[mood];
        return list ? [[subject, mood, list] as const] : [];
      }),
    ),
  ];
  const { weather } = DialogueConditions.shape;
  const flair = [
    ...DialogueProfile.options.map((profile) => ({ profile, conditions: undefined })),
    ...weather.unwrap().options.map((one) => ({
      profile: 'weather' as const,
      conditions: { weather: one },
    })),
    ...DialogueClouds.options.map((one) => ({
      profile: 'weather' as const,
      conditions: { clouds: [one] },
    })),
    ...MOUNTAIN_RAIN.map((one) => ({
      profile: 'weather' as const,
      conditions: { mountainRain: [one] },
    })),
  ].flatMap(({ profile, conditions }) => {
    const exchange = { id: 'one', kind: 'talk' as const, profile, conditions, lines: [], sources };
    const native = { code: 'bcl', label: 'Bikol' };
    const catalog = { native, translations: [], exchanges: [exchange] };
    return voicesOf(catalog, undefined).flair.one ?? [];
  });

  it('gives every mood at least three, different ones, with the plain one first', () => {
    for (const [subject, mood, list] of lists) {
      expect(list.length, `${subject} ${mood}`).toBeGreaterThanOrEqual(3);
      expect(new Set(list).size, `${subject} ${mood}`).toBe(list.length);
      expect(list[0], `${subject} ${mood}`).toBe(emojiGlyph(subject, mood));
    }
  });
  it('has a list of its own wherever the plain emoji is not the shared one', () => {
    for (const subject of EMOJI_SUBJECTS)
      for (const mood of EMOJI_MOODS)
        expect((own[subject]?.[mood] ?? emoji[mood])[0], `${subject} ${mood}`).toBe(
          emojiGlyph(subject, mood),
        );
  });
  it('has none that old computers cannot draw', () => {
    // The `v` flag is newer than the compiler's target.
    const emojiOnly = new RegExp('^\\p{RGI_Emoji}{1,3}$', 'v');
    const afterEmoji12 =
      /[\u{1F6D6}-\u{1F6DF}\u{1F6FB}-\u{1F6FF}\u{1F7F0}\u{1F90C}\u{1F972}\u{1F977}-\u{1F979}\u{1F9A3}\u{1F9A4}\u{1F9AB}-\u{1F9AD}\u{1F9CB}\u{1F9CC}\u{1FA74}-\u{1FA77}\u{1FA7B}-\u{1FA7F}\u{1FA83}-\u{1FA8F}\u{1FA96}-\u{1FAFF}]/u;
    expect(flair.length).toBeGreaterThan(60);
    for (const glyph of [...lists.flatMap(([, , list]) => list), ...flair]) {
      expect(glyph).toMatch(emojiOnly);
      expect(glyph).not.toMatch(afterEmoji12);
      expect(glyph).not.toContain('\u200D');
    }
  });
  it('moves only moods there are', () => {
    for (const mood of Object.keys(moves)) expect(EMOJI_MOODS).toContain(mood);
    expect(moves).toMatchObject({ foggy: 'drift', lit: 'hop' });
  });
});

describe('moodWords', () => {
  const set = { moods: ['hot'], subjects: ['person'], lines: [line('Kainit!')] };
  const file = (patch: object) => ({ sources, words: [{ ...set, ...patch }] });
  const schema = moodWords(languages);
  it('takes short words in every language, for people, drivers and animals', () => {
    for (const patch of [
      {},
      { figure: 'child' },
      { subjects: ['driver'], rides: ['jeepney', 'bus'] },
      { subjects: ['person', 'driver'] },
      { moods: ['bark'], subjects: ['dog'], lines: [line('Aw! Aw!')] },
      { moods: ['cloudy'], subjects: ['cloud'], lines: [line('Pufff!')] },
      { moods: ['raining'], subjects: ['cloud'], lines: [line('Plip! Plop!')] },
      { moods: ['roaring'], subjects: ['water'], lines: [line('Shaaa!')] },
    ])
      expect(schema.safeParse(file(patch)).success, JSON.stringify(patch)).toBe(true);
  });
  it.each([
    ['words for a mood must be', { lines: [line('a'.repeat(33))] }],
    ['words for a mood must be', { lines: [line('Kainit\nna')] }],
    ['missing translation', { lines: [{ en: 'So hot!', bcl: 'Kainit!' }] }],
    ['not declared', { lines: [{ ...line('Kainit!'), de: 'Heiß!' }] }],
    ['only people are adults or children', { subjects: ['person', 'dog'], figure: 'adult' }],
    ['only drivers have a ride', { rides: ['bus'] }],
    ['words of their own', { subjects: ['cloud'] }],
    ['words of their own', { moods: ['cloudy'], subjects: ['person', 'cloud'] }],
    ['only their own moods', { moods: ['raining', 'flooding'], subjects: ['cloud'] }],
    ['only their own moods', { moods: ['raining'], subjects: ['water'] }],
    ['Invalid', { subjects: ['driver'], rides: ['boat'] }],
    ['Invalid', { moods: ['sad'] }],
    ['Too small', { lines: [] }],
    ['Unrecognized', { note: 'x' }],
  ])('says "%s" of a bad set', (message, patch) => {
    const result = schema.safeParse(file(patch));
    expect(result.error?.issues.map((issue) => issue.message).join()).toContain(message);
  });
  it('needs a source', () => {
    expect(schema.safeParse({ ...file({}), sources: [] }).success).toBe(false);
  });
});

describe('voicesOf', () => {
  it('lists the wordings of each turn, the first one first, and the emoji that go with them', () => {
    const lines = [line('Tara, kakan!'), line('Sige!')];
    const talk = { kind: 'talk', profile: 'food', speakers: [0, 1], lines, sources };
    const catalog = dialogueCatalog(languages).parse({
      native: { code: 'bcl', label: 'Bikol' },
      translations: [{ code: 'en', label: 'English' }],
      exchanges: [
        { ...talk, id: 'eat', also: [[line('Kakan kita!')], []] },
        { ...talk, id: 'plain', profile: undefined },
      ],
    });
    const words = moodWords(languages).parse({
      sources,
      words: [{ moods: ['hot'], subjects: ['person'], lines: [line('Kainit!')] }],
    });
    const voices = voicesOf(catalog, words);
    expect(voices.lines).toEqual({
      eat: [[lines[0], line('Kakan kita!')], [lines[1]]],
      plain: [[lines[0]], [lines[1]]],
    });
    expect(voices.flair.eat).toContain('😋');
    expect(voices.flair).not.toHaveProperty('plain');
    expect(voices.words).toEqual(words.words);
    expect(JSON.stringify(voices)).not.toContain('Original composition');
  });
  it('has emoji for what the mountain does, all of them where a line fits more than once', () => {
    const talk = { kind: 'talk', profile: 'weather', speakers: [0], delivery: 'utterance' };
    const flair = (conditions: object) =>
      voicesOf(
        dialogueCatalog(languages).parse({
          native: { code: 'bcl', label: 'Bikol' },
          translations: [],
          exchanges: [{ ...talk, id: 'one', conditions, lines: [line('Panganuron!')], sources }],
        }),
        undefined,
      ).flair.one!;
    const [gathering, few] = [flair({ clouds: ['gathering'] }), flair({ clouds: ['few'] })];
    expect(gathering).toContain('☁️');
    expect(flair({ clouds: ['gathering', 'few'], weather: 'daylight' })).toEqual([
      ...new Set([...gathering, ...few]),
    ]);
    const [high, sinking] = [
      flair({ mountainRain: ['high'] }),
      flair({ mountainRain: ['sinking'] }),
    ];
    expect(high).toContain('🌊');
    expect(flair({ mountainRain: ['high', 'sinking'], anchor: 'river' })).toEqual([
      ...new Set([...high, ...sinking]),
    ]);
  });
  it('still has the emoji for a city that says nothing', () => {
    const voices = voicesOf(undefined, undefined);
    expect(voices).toMatchObject({ lines: {}, flair: {}, words: [] });
    expect(voices.emoji.happy).toContain('😊');
  });
});
