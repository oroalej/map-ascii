import { describe, expect, it } from 'vitest';
import { dialogueCatalog, DialogueScenes, MAX_EXCHANGES, RuntimeDialogueCatalog } from './dialogue';
import {
  dialogueChoices,
  greetingPeriod,
  runtimeDialogueCatalog,
  SPEAKING,
} from './dialogue-options';

const catalog = {
  native: { code: 'bcl', label: 'Bikol' },
  translations: [
    { code: 'en', label: 'English' },
    { code: 'fil', label: 'Tagalog' },
  ],
  exchanges: [
    {
      id: 'hello',
      kind: 'greet',
      period: 'morning',
      lines: [
        { en: 'Good morning!', bcl: 'Marhay na aga!', fil: 'Magandang umaga!' },
        { en: 'Good morning!', bcl: 'Marhay na aga!', fil: 'Magandang umaga!' },
      ],
      sources: [{ title: 'Phrase reference', url: 'https://example.org/reference' }],
    },
  ],
};
describe('curated dialogue', () => {
  const schema = dialogueCatalog(['bcl', 'fil']);
  it('accepts heat and clearing conditions and caps both catalogs alike', () => {
    for (const weather of ['heat', 'clearing']) {
      const exchanges = Array.from({ length: MAX_EXCHANGES }, (_, i) => ({
        ...catalog.exchanges[0]!,
        id: `weather-${i}`,
        conditions: { weather },
      }));
      const full = schema.parse({ ...catalog, exchanges });
      const scenes = dialogueChoices(full);
      expect(DialogueScenes.safeParse(scenes).success).toBe(true);
      expect(
        schema.safeParse({
          ...catalog,
          exchanges: [...exchanges, { ...exchanges[0], id: 'extra' }],
        }).success,
      ).toBe(false);
      expect(DialogueScenes.safeParse([...scenes, { ...scenes[0], id: 'extra' }]).success).toBe(
        false,
      );
    }
    expect(
      schema.safeParse({
        ...catalog,
        exchanges: [{ ...catalog.exchanges[0], conditions: { weather: 'snow' } }],
      }).success,
    ).toBe(false);
    const [scene] = dialogueChoices(schema.parse(catalog));
    expect(DialogueScenes.safeParse([{ ...scene, conditions: { weather: 'snow' } }]).success).toBe(
      false,
    );
  });
  it('takes the clouds and the rain on the mountain for the weather of a line, and for no call or cheer', () => {
    const line = {
      ...catalog.exchanges[0]!,
      kind: 'talk',
      period: undefined,
      profile: 'weather',
      delivery: 'utterance',
      lines: [catalog.exchanges[0]!.lines[0]],
      speakers: [0],
    };
    const fits = (patch: object) =>
      schema.safeParse({ ...catalog, exchanges: [{ ...line, ...patch }] }).success;
    expect(fits({})).toBe(false);
    for (const conditions of [
      { clouds: ['gathering'] },
      { clouds: ['covered', 'inside'] },
      { clouds: ['few'], weather: 'daylight' },
      { mountainRain: ['darkening'] },
      { mountainRain: ['rising', 'high'], anchor: 'river', weather: 'daylight' },
    ])
      expect(fits({ conditions }), JSON.stringify(conditions)).toBe(true);
    for (const conditions of [
      { clouds: [] },
      { clouds: ['foggy'] },
      { clouds: 'few' },
      { mountainRain: [] },
      { mountainRain: ['flooded'] },
      { mountainRain: 'high' },
    ])
      expect(fits({ conditions }), JSON.stringify(conditions)).toBe(false);
    expect(fits({ profile: 'peddler-call' })).toBe(true);
    const mountain = [{ clouds: ['few'] }, { mountainRain: ['high'] }];
    for (const conditions of mountain)
      expect(fits({ profile: 'peddler-call', conditions })).toBe(false);
    const cheer = { kind: 'cheer', profile: undefined };
    expect(fits({ ...cheer, conditions: { occasions: ['mass'] } })).toBe(true);
    for (const conditions of mountain)
      expect(fits({ ...cheer, conditions: { occasions: ['mass'], ...conditions } })).toBe(false);
  });
  it('gives the page no words, scenes or sources, and the scenes no words or sources', () => {
    const full = schema.parse({
      ...catalog,
      periods: { morningStart: 360, afternoonStart: 780, eveningStart: 1140 },
    });
    const runtime = runtimeDialogueCatalog(full)!;
    expect(RuntimeDialogueCatalog.parse(runtime)).toEqual(runtime);
    expect(runtime).not.toHaveProperty('exchanges');
    const scenes = dialogueChoices(full);
    expect(DialogueScenes.parse(scenes)).toEqual(scenes);
    expect(scenes.map(({ id }) => id)).toEqual(full.exchanges.map(({ id }) => id));
    expect(JSON.stringify([runtime, scenes])).not.toMatch(/sources|aga!/);
    expect(runtime).toEqual({ native: full.native, translations: full.translations, periods: full.periods }); // prettier-ignore
    expect(schema.safeParse(runtime).success).toBe(false);
    expect(full.exchanges[0]!.sources).toHaveLength(1);
    expect(runtimeDialogueCatalog(undefined)).toBeUndefined();
  });
  it('gives a cheer either its events or its moment of the street works', () => {
    const cheer = (conditions: object, patch: object = {}) => ({
      ...catalog,
      exchanges: [
        {
          ...catalog.exchanges[0]!,
          period: undefined,
          kind: 'cheer',
          delivery: 'utterance',
          lines: [catalog.exchanges[0]!.lines[0]],
          speakers: [0],
          conditions,
          ...patch,
        },
      ],
    });
    const said = schema.parse(cheer({ works: 'flag-stop' }));
    expect(dialogueChoices(said)).toEqual([
      expect.objectContaining({ kind: 'cheer', turns: 1, conditions: { works: 'flag-stop' } }),
    ]);
    expect(DialogueScenes.safeParse(dialogueChoices(said)).success).toBe(true);
    expect(schema.safeParse(cheer({ occasions: ['parade'] })).success).toBe(true);
    // One that has to do with a road accident counts as such a moment too.
    expect(schema.safeParse(cheer({ works: 'road-open' })).success).toBe(true);
    for (const wrong of [
      cheer({}),
      cheer({ works: 'lunch' }),
      cheer({ works: ['flag-stop'] }),
      cheer({ works: 'flag-stop', occasions: ['parade'] }),
      cheer({ works: 'flag-stop', weather: 'heat' }),
      cheer({ works: 'flag-stop' }, { profile: 'courtesy' }),
      cheer({ works: 'flag-stop' }, { kind: 'talk' }),
    ])
      expect(schema.safeParse(wrong).success).toBe(false);
  });
  it('separates one speaking turn from the actual participant slot', () => {
    const base = {
      ...catalog.exchanges[0],
      delivery: 'utterance',
      profile: 'greeting',
      lines: [catalog.exchanges[0]!.lines[0]],
      speakers: [1],
    };
    const parsed = schema.parse({ ...catalog, exchanges: [base] });
    expect(dialogueChoices(parsed)[0]).toMatchObject({
      delivery: 'utterance',
      speakers: [1],
      turns: 1,
    });
    for (const change of [
      { speakers: [2] },
      { lines: catalog.exchanges[0]!.lines },
      { delivery: 'exchange' },
      { kind: 'look', profile: 'place-reaction', period: undefined },
    ])
      expect(schema.safeParse({ ...catalog, exchanges: [{ ...base, ...change }] }).success).toBe(
        false,
      );
    const vendor = { ...base, kind: 'talk', profile: 'vendor-thanks', period: undefined };
    expect(schema.safeParse({ ...catalog, exchanges: [vendor] }).success).toBe(true);
    for (const profile of ['vendor-thanks', 'transit', 'companion'])
      expect(
        schema.safeParse({
          ...catalog,
          exchanges: [{ ...vendor, profile, speakers: [2] }],
        }).success,
      ).toBe(false);
    for (const profile of ['vendor-order', 'directions'])
      expect(
        schema.safeParse({
          ...catalog,
          exchanges: [{ ...vendor, profile, conditions: { anchor: 'stall' } }],
        }).success,
      ).toBe(false);
  });
  it('keeps role and scene metadata in text-free choices and rejects mismatched contracts', () => {
    const entry = { ...catalog.exchanges[0], profile: 'greeting', speakers: [0, 1] };
    const valid = schema.parse({ ...catalog, exchanges: [entry] });
    expect(dialogueChoices(valid)[0]).toMatchObject({ profile: 'greeting', speakers: [0, 1] });
    for (const change of [
      { speakers: [0, 0] },
      { speakers: [0, 2] },
      { speakers: undefined },
      { profile: 'vendor-order' },
      { conditions: { event: 'catch' } },
      { conditions: { audience: 'adult-child' } },
    ])
      expect(schema.safeParse({ ...catalog, exchanges: [{ ...entry, ...change }] }).success).toBe(
        false,
      );
  });
  it('has the lines of a scene say what for, and only by one alone', () => {
    const line = {
      ...{ id: 'heave', kind: 'talk', profile: 'heave', delivery: 'utterance', speakers: [0] },
      ...{ lines: [catalog.exchanges[0]!.lines[0]], sources: [{ title: 'Original' }] },
      conditions: { act: 'push' },
    };
    const valid = (patch: object) =>
      schema.safeParse({ ...catalog, exchanges: [{ ...line, ...patch }] }).success;
    expect(valid({})).toBe(true);
    expect(valid({ profile: 'rescue', conditions: { act: 'thanks' } })).toBe(true);
    expect(valid({ profile: 'power', conditions: undefined })).toBe(true);
    for (const act of ['stop', 'go'])
      expect(valid({ profile: 'junction', conditions: { act } }), act).toBe(true);
    for (const act of ['call', 'water'])
      expect(valid({ profile: 'fire', conditions: { act } }), act).toBe(true);
    for (const wrong of [
      { conditions: undefined },
      { conditions: { act: 'thanks' } },
      { conditions: { act: 'sing' } },
      { conditions: { act: 'stop' } },
      { profile: 'junction', conditions: undefined },
      { profile: 'junction' },
      { profile: 'power' },
      { profile: 'fire' },
      { profile: 'fire', conditions: undefined },
      { profile: 'rescue', conditions: { act: 'water' } },
      { profile: 'courtesy' },
      { delivery: 'exchange', lines: [line.lines[0], line.lines[0]], speakers: [0, 1] },
    ])
      expect(valid(wrong), JSON.stringify(wrong)).toBe(false);
    const choice = dialogueChoices(schema.parse({ ...catalog, exchanges: [line] }))[0]!;
    expect(choice.conditions).toEqual({ act: 'push' });
  });
  it('supports ordered city-local greeting boundaries and rejects malformed schedules', () => {
    const periods = { morningStart: 360, afternoonStart: 780, eveningStart: 1140 };
    expect(schema.parse({ ...catalog, periods }).periods).toEqual(periods);
    for (const [minutes, expected] of [
      [359, 'evening'],
      [360, 'morning'],
      [779, 'morning'],
      [780, 'afternoon'],
      [1139, 'afternoon'],
      [1140, 'evening'],
      [0, 'evening'],
    ] as const)
      expect(greetingPeriod(minutes, periods)).toBe(expected);
    for (const changes of [
      { morningStart: -1 },
      { morningStart: 1.5 },
      { afternoonStart: 360 },
      { eveningStart: 1440 },
      { extra: 1 },
    ])
      expect(schema.safeParse({ ...catalog, periods: { ...periods, ...changes } }).success).toBe(
        false,
      );
  });
  it('validates complete translations and compiles only text-free worker choices', () => {
    const parsed = schema.parse(catalog);
    expect(dialogueChoices(parsed)).toEqual([
      { id: 'hello', kind: 'greet', period: 'morning', turns: 2, seconds: 2.2 },
    ]);
  });
  it('keeps a turn up for as long as its longest wording takes, within bounds', () => {
    const [hello] = catalog.exchanges;
    const seconds = (letters: number) => {
      const long = { ...hello!.lines[0]!, bcl: 'a'.repeat(letters) };
      const exchanges = [{ ...hello, also: [[], [long]] }];
      return dialogueChoices(schema.parse({ ...catalog, exchanges }))[0]!.seconds;
    };
    expect(seconds(1)).toBe(SPEAKING.least);
    expect(seconds(30)).toBe(SPEAKING.starts + 30 * SPEAKING.letter);
    expect(seconds(96)).toBe(SPEAKING.most);
  });
  it('takes other wordings, one list for each turn, in every language', () => {
    const [hello] = catalog.exchanges;
    const other = hello!.lines[0]!;
    const { fil: _fil, ...partial } = other;
    for (const [also, valid] of [
      [[[other], []], true],
      [[[], []], true],
      [[[other]], false],
      [[[other], [], []], false],
      [[[partial], []], false],
      [[Array(7).fill(other), []], false],
    ] as const)
      expect(
        schema.safeParse({ ...catalog, exchanges: [{ ...hello, also }] }).success,
        JSON.stringify(also),
      ).toBe(valid);
  });
  it('rejects incomplete/undeclared languages, duplicate ids, missing sources and malformed turns', () => {
    const missing = structuredClone(catalog);
    Reflect.deleteProperty(missing.exchanges[0]!.lines[0]!, 'fil');
    expect(schema.safeParse(missing).success).toBe(false);
    expect(dialogueCatalog(['fil']).safeParse(catalog).success).toBe(false);
    expect(
      schema.safeParse({ ...catalog, translations: [...catalog.translations, catalog.native] })
        .success,
    ).toBe(false);
    expect(
      schema.safeParse({ ...catalog, exchanges: [...catalog.exchanges, ...catalog.exchanges] })
        .success,
    ).toBe(false);
    for (const changes of [
      { sources: [] },
      { lines: [] },
      { period: undefined },
      { kind: 'look' },
      { lines: [{ en: 'Hi\nthere', bcl: 'Hi', fil: 'Hi' }, catalog.exchanges[0]!.lines[1]] },
    ])
      expect(
        schema.safeParse({ ...catalog, exchanges: [{ ...catalog.exchanges[0], ...changes }] })
          .success,
      ).toBe(false);
  });
  it.each([
    [0, 'evening'],
    [299, 'evening'],
    [300, 'morning'],
    [719, 'morning'],
    [720, 'afternoon'],
    [1079, 'afternoon'],
    [1080, 'evening'],
    [1439, 'evening'],
  ])('selects the local greeting at minute %s', (minutes, period) => {
    expect(greetingPeriod(minutes)).toBe(period);
  });
});
