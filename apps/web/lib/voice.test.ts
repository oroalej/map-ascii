// @vitest-environment node
import { emojiGlyph, type SpokenLine, type Voices } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { Voice, VOICE } from './voice';

const line = (bcl: string): SpokenLine => ({ bcl, en: `${bcl} (en)` });
const voices: Voices = {
  lines: { chat: [[line('Kumusta?'), line('Uy!'), line('Hoy!!'), line('Ay...')]] },
  flair: { chat: ['🙂', '👋'] },
  words: [
    { moods: ['hot', 'tired'], subjects: ['person', 'driver'], lines: [line('Kainit!')] },
    { moods: ['hot'], subjects: ['person'], figure: 'child', lines: [line('Ice cream!')] },
    { moods: ['honk'], subjects: ['driver'], lines: [line('Oy!')] },
    { moods: ['honk'], subjects: ['driver'], rides: ['bicycle'], lines: [line('Kring!')] },
  ],
  emoji: { hot: ['🥵', '☀️', '💦'], happy: ['😊', '😀'] } as Voices['emoji'],
  own: { dog: { happy: ['💕', '🐶'] } },
  moves: { hot: 'tremble' },
};
const always = () => 0;
const seeded = (seed: number) => () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};
/** Gives these numbers, then zeros. */
const rolls = (...numbers: number[]) => {
  return () => numbers.shift() ?? 0;
};
const chat = { id: 'person:1', exchangeId: 'chat', line: 0 };
const times = <T>(count: number, make: () => T) => Array.from({ length: count }, make);

describe('says', () => {
  it('has nobody speak before the words have loaded, or of a turn it does not know', () => {
    expect(new Voice(undefined, 'bcl').says(chat)).toBeUndefined();
    expect(new Voice(voices, 'bcl').says({ ...chat, line: 1 })).toBeUndefined();
    expect(new Voice(voices, 'bcl').says({ ...chat, exchangeId: 'new' })).toBeUndefined();
  });
  it('goes through all the wordings before it says one again, over whomever', () => {
    const voice = new Voice(voices, 'bcl', seeded(3));
    let i = 0;
    const said = times(40, () => voice.says({ ...chat, id: `person:${i++}` })!.line!.bcl);
    expect(new Set(said.slice(0, 4)).size).toBe(4);
    said.slice(1).forEach((words, at) => expect(words).not.toBe(said[at]));
  });
  it('is loud for a peddler, an event and a shout, and soft for what trails off', () => {
    const voice = new Voice(voices, 'bcl', always);
    const tones = times(4, () => voice.says(chat)!);
    expect(tones.map(({ line: words, tone }) => [words!.bcl, tone])).toEqual([
      ['Kumusta?', undefined],
      ['Uy!', undefined],
      ['Hoy!!', 'loud'],
      ['Ay...', 'soft'],
    ]);
    for (const id of ['peddler:1', 'event:1'])
      expect(new Voice(voices, 'bcl', always).says({ ...chat, id })!.tone).toBe('loud');
  });
  it('ends in an emoji now and then', () => {
    const voice = new Voice(voices, 'bcl', seeded(5));
    const ends = times(2000, () => voice.says(chat)!.glyph).filter(Boolean);
    expect(ends.length / 2000).toBeCloseTo(VOICE.flair, 1);
  });
});

describe('feels', () => {
  it('says a line of the conversation it is asked for, whatever its mood has words for', () => {
    const voice = new Voice(voices, 'bcl', always);
    const cue = { subject: 'person', mood: 'hot', says: 'chat' } as const;
    expect(voice.feels(cue, true)).toMatchObject({ line: { bcl: 'Kumusta?' }, glyph: '🥵' });
    expect(voice.feels({ ...cue, says: 'new' }, true).line).toBeUndefined();
  });
  const hot = { subject: 'person', mood: 'hot' } as const;
  it('shows the plain emoji before the others have loaded', () => {
    const voice = new Voice(undefined, 'bcl', always);
    for (const subject of ['person', 'dog', 'cat'] as const)
      expect(voice.feels({ subject, mood: 'happy' }, true)).toEqual({
        glyph: emojiGlyph(subject, 'happy'),
      });
  });
  it('shows what an animal shows, and otherwise what everybody does', () => {
    const shown = (subject: 'dog' | 'cat') => {
      const voice = new Voice(voices, 'bcl', seeded(9));
      return new Set(times(20, () => voice.feels({ subject, mood: 'happy' }, true).glyph));
    };
    expect(shown('dog')).toEqual(new Set(['💕', '🐶']));
    expect(shown('cat')).toEqual(new Set(['😊', '😀']));
  });
  it('puts it into words, with the emoji or without, as the dice fall', () => {
    const feels = (...dice: number[]) => new Voice(voices, 'bcl', rolls(...dice)).feels(hot, true);
    const move = 'tremble';
    expect(feels(VOICE.words)).toEqual({ glyph: '🥵', move });
    expect(feels(0, 0, 0)).toEqual({ line: line('Kainit!'), glyph: '🥵', move });
    expect(feels(0, 0, VOICE.both)).toEqual({ line: line('Kainit!'), move });
    // One who was clicked answers in words more often.
    const asked = new Voice(voices, 'bcl', rolls(VOICE.words));
    expect(asked.feels({ ...hot, poke: true }, true).line).toBeDefined();
  });
  it('has a cloud answer whoever blows it open with words and emoji of its own', () => {
    const own: Voices = {
      ...voices,
      words: [
        { moods: ['cloudy'], subjects: ['person'], lines: [line('Kadakul!')] },
        { moods: ['cloudy'], subjects: ['cloud'], lines: [line('Pufff!')] },
      ],
      own: { cloud: { cloudy: ['💨'] } },
    };
    const cloud = { subject: 'cloud', mood: 'cloudy' } as const;
    // Mostly in words, and in an emoji now and then.
    const said = new Voice(own, 'bcl', rolls(VOICE.asked)).feels(cloud, true);
    expect(said).toEqual({ line: line('Pufff!'), glyph: '💨' });
    expect(new Voice(own, 'bcl', rolls(VOICE.told)).feels(cloud, true)).toEqual({ glyph: '💨' });
  });
  it('has no words while speech is off, nor for a mood without any', () => {
    const voice = new Voice(voices, 'bcl', always);
    for (const said of [
      ...times(20, () => voice.feels(hot, false)),
      ...times(20, () => voice.feels({ ...hot, wordless: true }, true)),
      ...times(20, () => voice.feels({ subject: 'dog', mood: 'hot' }, true)),
    ]) {
      expect(said.line).toBeUndefined();
      expect(said.glyph).toBeDefined();
    }
  });
  it('finds words that suit who it is and what they ride', () => {
    const words = (cue: Parameters<Voice['feels']>[0]) => {
      const voice = new Voice(voices, 'bcl', always);
      return new Set(times(10, () => voice.feels(cue, true).line?.bcl));
    };
    expect(words({ ...hot, figure: 'adult' })).toEqual(new Set(['Kainit!']));
    expect(words({ ...hot, figure: 'child' })).toEqual(new Set(['Kainit!', 'Ice cream!']));
    const honk = { subject: 'driver', mood: 'honk' } as const;
    expect(words({ ...honk, ride: 'bus' })).toEqual(new Set(['Oy!']));
    expect(words({ ...honk, ride: 'bicycle' })).toEqual(new Set(['Oy!', 'Kring!']));
  });
  it('never shows the same emoji twice in a row', () => {
    const voice = new Voice(voices, 'bcl', seeded(11));
    const shown = times(200, () => voice.feels(hot, false).glyph);
    shown.slice(1).forEach((glyph, i) => expect(glyph).not.toBe(shown[i]));
  });
});

describe("answers, routes and ways of one's own", () => {
  const words: Voices['words'] = [
    { moods: ['curious'], subjects: ['person'], lines: [line('Ano daa?')] },
    { moods: ['curious'], subjects: ['person'], to: ['sneeze'], lines: [line('Sipon?')] },
    { moods: ['calling'], subjects: ['driver'], rides: ['jeepney'], lines: [line('Lunad na!')] },
    {
      moods: ['calling'],
      subjects: ['driver'],
      rides: ['jeepney'],
      bound: 'pacol',
      lines: [line('Pacol!')],
    },
    { moods: ['hot'], subjects: ['person'], lines: [line('Kainit!')] },
    { moods: ['hot'], subjects: ['person'], traits: ['joker'], lines: [line('Luto na ako!')] },
  ];
  const said = (cue: Parameters<Voice['feels']>[0]) => {
    const voice = new Voice({ ...voices, words }, 'bcl', seeded(11));
    const lines = times(400, () => voice.feels(cue, true).line?.bcl).filter((l) => l !== undefined);
    return { lines: new Set(lines), share: lines.length / 400 };
  };
  it('answers somebody with what fits their mood, and says that to nobody else', () => {
    const curious = { subject: 'person', mood: 'curious' } as const;
    const answer = said({ ...curious, to: 'sneeze' });
    expect(answer.lines).toEqual(new Set(['Sipon?']));
    expect(answer.share).toBeCloseTo(VOICE.told, 1);
    expect(said(curious).lines).toEqual(new Set(['Ano daa?']));
    expect(said({ ...curious, to: 'tired' }).lines).toEqual(new Set(['Ano daa?']));
  });
  it('calls out only the end a driver is bound for', () => {
    const calling = { subject: 'driver', mood: 'calling', ride: 'jeepney' } as const;
    expect(said({ ...calling, bound: 'pacol' }).lines).toEqual(new Set(['Pacol!', 'Lunad na!']));
    expect(said({ ...calling, bound: 'centro' }).lines).toEqual(new Set(['Lunad na!']));
    expect(said(calling).lines).toEqual(new Set(['Lunad na!']));
  });
  it('has a joker joke, besides what anybody says', () => {
    const hot = { subject: 'person', mood: 'hot' } as const;
    expect(said({ ...hot, trait: 'joker' }).lines).toEqual(new Set(['Kainit!', 'Luto na ako!']));
    expect(said({ ...hot, trait: 'shy' }).lines).toEqual(new Set(['Kainit!']));
  });
});
