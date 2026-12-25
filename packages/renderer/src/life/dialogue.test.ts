import { describe, expect, it } from 'vitest';
import { epochDay, type DialogueChoice } from '@atlas/shared';
import {
  DialogueMemory,
  DialogueSelector,
  dialogueEligible,
  dialogueDay,
  endingOf,
  makeDialogueContext,
  type DialogueContext,
} from './dialogue';

const context: DialogueContext = { minutes: 720, rain: 0, wind: 0, figures: ['adult', 'adult'] };
const entries: DialogueChoice[] = Array.from({ length: 12 }, (_, i) => ({
  id: `chat-${i}`,
  kind: 'talk',
  turns: 2,
  profile: 'reunion',
  speakers: [0, 1],
}));
describe('contextual dialogue', () => {
  it('restricts shade and clearing scenes to explicit conditions and current weather', () => {
    const heat: DialogueChoice = {
      id: 'heat',
      kind: 'talk',
      profile: 'weather',
      turns: 2,
      conditions: { weather: 'heat' },
    };
    const clearing: DialogueChoice = {
      ...heat,
      id: 'clearing',
      conditions: { weather: 'clearing' },
    };
    const shaded = { ...context, profiles: ['weather'] as const, shaded: true, sunAltitude: 60 };
    expect(dialogueEligible(heat, shaded)).toBe(true);
    for (const change of [
      { shaded: false },
      { sunAltitude: undefined },
      { sunAltitude: 40 },
      { minutes: 540 },
      { rain: 0.01 },
    ])
      expect(dialogueEligible(heat, { ...shaded, ...change })).toBe(false);
    const pending = { ...context, profiles: ['weather'] as const, sheltered: true, clearing: true };
    expect(dialogueEligible(clearing, pending)).toBe(true);
    for (const change of [{ sheltered: false }, { clearing: false }, { rain: 1 }])
      expect(dialogueEligible(clearing, { ...pending, ...change })).toBe(false);
    for (const c of [shaded, pending])
      for (const weather of [undefined, 'calm'] as const)
        expect(
          dialogueEligible({ ...heat, conditions: weather ? { weather } : undefined }, c),
        ).toBe(false);
    expect(
      dialogueEligible({ ...heat, conditions: undefined }, { ...context, profiles: ['weather'] }),
    ).toBe(true);
  });
  it('speaks of the sunrise and the sunset while the sun is low, each on its side of noon', () => {
    const [sunrise, sunset] = (['sunrise', 'sunset'] as const).map((weather): DialogueChoice => ({
      id: weather,
      kind: 'talk',
      profile: 'weather',
      turns: 2,
      conditions: { weather },
    })) as [DialogueChoice, DialogueChoice];
    const dawn = { ...context, minutes: 375, sunAltitude: 3 },
      dusk = { ...dawn, minutes: 1035 };
    expect(dialogueEligible(sunrise, dawn)).toBe(true);
    expect(dialogueEligible(sunset, dawn)).toBe(false);
    expect(dialogueEligible(sunset, dusk)).toBe(true);
    expect(dialogueEligible(sunrise, dusk)).toBe(false);
    for (const change of [
      { sunAltitude: 20 },
      { sunAltitude: undefined },
      { rain: 0.1 },
      { cover: 1 },
    ])
      expect(dialogueEligible(sunset, { ...dusk, ...change })).toBe(false);
  });

  it('talks about wet streets only once the rain is over, and mostly about them then', () => {
    const wet: DialogueChoice[] = [0, 1, 2].map((i) => ({
      ...entries[0]!,
      id: `wet-${i}`,
      profile: 'companion',
      conditions: { weather: 'after-rain' },
    }));
    const after = { ...context, profiles: ['companion', 'reunion'] as const, wetStreets: 1 };
    expect(dialogueEligible(wet[0]!, after)).toBe(true);
    for (const change of [{ wetStreets: undefined }, { wetStreets: 0.3 }, { rain: 1 }])
      expect(dialogueEligible(wet[0]!, { ...after, ...change })).toBe(false);
    const said = (c: DialogueContext) => {
      const selector = new DialogueSelector(3, [...entries, ...wet]);
      return Array.from({ length: 5 }, () => selector.choose('talk', c, [{}, {}])!.id);
    };
    expect(said(after).filter((id) => id.startsWith('wet')).length).toBeGreaterThan(1);
    expect(said({ ...after, wetStreets: 0 }).some((id) => id.startsWith('wet'))).toBe(false);
  });
  it('shares defaults, participants and all-participant anchor reach while retaining focus', () => {
    const people = [
      { x: 0, y: 0, figure: 'adult', place: 'monument' },
      { x: 20, y: 0, figure: 'child' },
    ];
    const anchors = [
      { x: 0, y: 0, kind: 'seat' as const, source: 1 },
      { x: 10, y: 0, kind: 'monument' as const, source: 2 },
    ];
    const options = { perMeter: 1, reach: 15 };
    const result = makeDialogueContext(people, anchors, options);
    expect(result.nearby).toEqual([anchors[1]]);
    expect(result.context).toEqual({
      minutes: 720,
      rain: 0,
      wind: 0,
      place: 'monument',
      figures: ['adult', 'child'],
      anchors: ['monument'],
    });
    expect(makeDialogueContext([people[0]!], anchors, options).context.anchors).toEqual([
      'seat',
      'monument',
    ]);
    expect(makeDialogueContext(people, anchors, options, anchors[0]).context.anchors).toEqual([
      'seat',
    ]);
    const scene = {
      ...makeDialogueContext(people, anchors, { ...options, minutes: 1200, rain: 0.2, wind: 0.8 })
        .context,
      easing: true,
      arrival: true,
      sheltered: true,
    };
    expect(scene).toMatchObject({
      minutes: 1200,
      rain: 0.2,
      wind: 0.8,
      easing: true,
      arrival: true,
      sheltered: true,
    });
    expect(makeDialogueContext(people, anchors, { perMeter: 2, reach: 15 }).nearby).toEqual(
      anchors,
    );
  });
  it('keeps silent outcomes bounded and independent of dialogue selection', () => {
    const memory = new DialogueMemory(1);
    const remark: DialogueChoice = {
      ...entries[0]!,
      delivery: 'utterance',
      turns: 1,
      speakers: [0],
    };
    for (let cycle = 0; cycle < 10; cycle++)
      expect(Array.from({ length: 3 }, () => memory.voiced(remark)).filter(Boolean)).toHaveLength(
        2,
      );
    expect(memory.voiced(entries[0]!)).toBe(true);
    const alone = { ...context, figures: ['adult'], delivery: 'utterance' as const };
    expect(dialogueEligible(entries[0]!, alone)).toBe(false);
    expect(dialogueEligible(remark, alone)).toBe(true);
    expect(dialogueEligible({ ...remark, speakers: [1] }, alone)).toBe(false);
  });
  it('shares cooldowns and remembers unsuccessful ambient rolls across camera re-entry', () => {
    const memory = new DialogueMemory(1),
      owner = {};
    memory.reserve([owner], 63);
    expect(memory.ready([owner], 62.9)).toBe(false);
    expect(memory.ready([owner], 63)).toBe(true);
    const attempts = Array.from({ length: 100 }, (_, epoch) => {
      const attempt = memory.ambientAttempt(owner, epoch * 60);
      expect(memory.ambientAttempt(owner, epoch * 60 + 59)).toBe(false);
      return attempt;
    });
    expect(attempts.filter(Boolean).length).toBeGreaterThan(10);
    expect(attempts.filter(Boolean).length).toBeLessThan(40);
    memory.clear();
    expect(memory.ready([owner], 0)).toBe(true);
  });
  it('keeps ambient cooldown independent while respecting foreground speech and reset', () => {
    const memory = new DialogueMemory(1),
      owner = {};
    memory.reserveAmbient([owner], 63);
    expect(memory.ready([owner], 20)).toBe(true);
    expect(memory.ambientReady([owner], 20)).toBe(false);
    memory.reserve([owner], 100);
    expect(memory.ambientReady([owner], 64)).toBe(false);
    memory.clear();
    expect(memory.ambientReady([owner], 0)).toBe(true);
  });
  it('records only admitted choices and relaxes older history before newer history', () => {
    const selector = new DialogueSelector(1, entries);
    const owners = [{}];
    const chosen = selector.choose('talk', context, owners, false)!;
    expect(selector.memory.recent).toEqual([]);
    selector.admit(chosen, owners);
    expect(selector.memory.recent).toEqual([chosen.id]);
    selector.memory.remember('newer', owners);
    expect(selector.memory.rank(chosen.id, owners)).toBeLessThan(
      selector.memory.rank('newer', owners),
    );
  });
  it('exhausts a stable pool without repeats, including across bag boundaries', () => {
    const selector = new DialogueSelector(1, entries),
      owners = [{}, {}];
    const selected = Array.from({ length: 36 }, () => selector.choose('talk', context, owners)!.id);
    for (let i = 0; i < 36; i += 12) expect(new Set(selected.slice(i, i + 12)).size).toBe(12);
    for (let i = 1; i < selected.length; i++) expect(selected[i]).not.toBe(selected[i - 1]);
  });
  it('shares bounded recent history across tiles and resets on world disposal', () => {
    const memory = new DialogueMemory(),
      owners = [{}, {}];
    const a = new DialogueSelector(1, entries, undefined, memory);
    const b = new DialogueSelector(1, entries, undefined, memory);
    const first = a.choose('talk', context, owners)!;
    expect(b.choose('talk', context, owners)!.id).not.toBe(first.id);
    for (let i = 0; i < 100; i++) a.choose('talk', context, owners);
    expect(memory.recent).toHaveLength(60);
    memory.clear();
    expect(memory.recent).toHaveLength(0);
  });
  it('answers with any kind that fits, and repeats nothing while others are left', () => {
    const asked = {
      ...context,
      profiles: ['greeting', 'noticed'] as const,
      figures: ['adult'] as const,
    };
    const answers = entries.map((entry, i): DialogueChoice => ({
      ...entry,
      ...(i % 2
        ? { kind: 'talk', profile: 'noticed' }
        : { kind: 'greet', profile: 'greeting', period: 'afternoon' }),
      delivery: 'utterance',
      speakers: [0],
      turns: 1,
    }));
    const memory = new DialogueMemory();
    const selectors = [1, 2].map(
      (seed) =>
        new DialogueSelector(
          seed,
          [...answers, { ...entries[0]!, id: 'other' }],
          undefined,
          memory,
        ),
    );
    // Whichever tile they are in.
    const said = Array.from({ length: 60 }, (_, i) => selectors[i % 2]!.request(asked)!.id);
    expect(new Set(said.slice(0, 12))).toEqual(new Set(answers.map(({ id }) => id)));
    // After that nothing comes back before half of the rest did.
    for (let i = 6; i < said.length; i++) expect(said.slice(i - 6, i)).not.toContain(said[i]);
    expect(said.slice(12, 24)).not.toEqual(said.slice(24, 36));
    expect(memory.recent).toEqual([]);
    expect(selectors[0]!.request({ ...asked, profiles: ['weather'] })).toBeUndefined();
  });
  it('requires real anchors, supported speakers, context and actual service events', () => {
    const base = entries[0]!;
    expect(
      dialogueEligible({ ...base, profile: 'directions', conditions: { anchor: 'stop' } }, context),
    ).toBe(false);
    expect(
      dialogueEligible(
        { ...base, profile: 'directions', conditions: { anchor: 'stop' } },
        { ...context, anchors: ['stop'] },
      ),
    ).toBe(true);
    expect(dialogueEligible({ ...base, speakers: [0, 2] }, context)).toBe(false);
    expect(dialogueEligible({ ...base, profile: 'school' }, context)).toBe(false);
    expect(dialogueEligible({ ...base, profile: 'vendor-order' }, context)).toBe(false);
    const transit = {
      ...base,
      profile: 'transit' as const,
      conditions: { event: 'arrival' as const },
    };
    expect(dialogueEligible(transit, { ...context, profiles: ['transit'] })).toBe(false);
    expect(dialogueEligible(transit, { ...context, profiles: ['transit'], arrival: true })).toBe(
      true,
    );
  });
  it('remarks on a drizzle and on rain in sunshine while they fall, and then on no fair weather', () => {
    const said = (weather: 'drizzle' | 'sun-and-rain' | 'daylight' | 'calm', c: object) =>
      dialogueEligible({ ...entries[0]!, conditions: { weather } }, { ...context, ...c });
    // Nobody shelters from either, so neither counts as `rain`.
    const [drizzle, sunny] = [
      { falls: 'drizzle', rain: 0.3 },
      { falls: 'sunshower', rain: 0.3 },
    ];
    expect([said('drizzle', drizzle), said('sun-and-rain', sunny)]).toEqual([true, true]);
    expect([said('drizzle', sunny), said('sun-and-rain', drizzle)]).toEqual([false, false]);
    expect([said('drizzle', {}), said('sun-and-rain', {})]).toEqual([false, false]);
    expect([said('daylight', drizzle), said('calm', sunny)]).toEqual([false, false]);
    expect([said('daylight', {}), said('calm', {})]).toEqual([true, true]);
  });
  it('remarks on rain that strong wind drives in under the roof, not on either alone', () => {
    const said = (c: object) =>
      dialogueEligible(
        { ...entries[0]!, conditions: { weather: 'wind-and-rain' } },
        { ...context, falls: 'steady', rain: 0.6, wind: 1, sheltered: true, ...c },
      );
    expect(said({})).toBe(true);
    for (const less of [{ wind: 0.5 }, { rain: 0.3 }, { sheltered: false }])
      expect(said(less)).toBe(false);
  });
  it('allows rain remarks only from shelters and easing only after observed decline', () => {
    const entry = {
      ...entries[0]!,
      profile: 'weather' as const,
      conditions: { weather: 'easing' as const },
    };
    expect(dialogueEligible(entry, { ...context, rain: 0.6, easing: true })).toBe(false);
    expect(dialogueEligible(entry, { ...context, rain: 0.6, sheltered: true })).toBe(false);
    expect(dialogueEligible(entry, { ...context, rain: 0.6, sheltered: true, easing: true })).toBe(
      true,
    );
  });
});

it('hopes for no flood only while streets are dry', () => {
  const entry = { ...entries[0]!, conditions: { dry: true as const } };
  expect(dialogueEligible(entry, context)).toBe(true);
  expect(dialogueEligible(entry, { ...context, flooded: true })).toBe(false);
});

describe('lines for a moment', () => {
  const line = (conditions: DialogueChoice['conditions'], id = 'line'): DialogueChoice => ({
    ...entries[0]!,
    id,
    conditions,
  });
  const on = (month: number, weekday = 4, season?: string, preview = false) => ({
    ...context,
    day: { month, weekday, preview, ...(season && { season }) },
  });
  it('knows the hour, past midnight too', () => {
    const late = line({ hours: [1320, 240] });
    for (const [minutes, fits] of [
      [1319, false],
      [1320, true],
      [0, true],
      [239, true],
      [240, false],
    ] as const)
      expect(dialogueEligible(late, { ...context, minutes })).toBe(fits);
    expect(dialogueEligible(line({ hours: [420, 480] }), { ...context, minutes: 450 })).toBe(true);
  });
  it('knows the month, the season and the weekday, and leaves the calendar to a visitor who chose', () => {
    const christmas = line({ months: [12], seasons: ['christmas'] });
    expect(dialogueEligible(christmas, context)).toBe(false);
    expect(dialogueEligible(christmas, on(12))).toBe(true);
    expect(dialogueEligible(christmas, on(1, 4, 'christmas'))).toBe(true);
    expect(dialogueEligible(christmas, on(9))).toBe(false);
    expect(dialogueEligible(christmas, on(12, 4, 'penafrancia-fiesta', true))).toBe(false);
    expect(dialogueEligible(christmas, on(9, 4, 'christmas', true))).toBe(true);
    const sunday = line({ weekdays: [0], months: [12] });
    expect(dialogueEligible(sunday, on(12, 0))).toBe(true);
    expect(dialogueEligible(sunday, on(12, 1))).toBe(false);
  });
  it('reads the day of the city off its calendar', () => {
    const date = { epochDay: epochDay(2026, 9, 20), weekday: 0, preview: false };
    expect(dialogueDay({ date, season: 'penafrancia-fiesta' })).toEqual({
      month: 9,
      weekday: 0,
      preview: false,
      season: 'penafrancia-fiesta',
    });
    expect(dialogueDay({ date, season: null })).not.toHaveProperty('season');
    expect(dialogueDay()).toBeUndefined();
  });
  it('speaks of the clouds only on the slopes, while they do that, and out of the rain', () => {
    const clouds = {
      ...line({ clouds: ['gathering', 'covered'] }),
      profile: 'weather' as const,
    };
    const there = { ...context, clouds: 'covered' as const };
    expect(dialogueEligible(clouds, { ...there, profiles: ['weather'] })).toBe(true);
    expect(dialogueEligible(clouds, { ...there, clouds: 'gathering' })).toBe(true);
    for (const change of [{ clouds: undefined }, { clouds: 'few' as const }, { rain: 0.3 }])
      expect(dialogueEligible(clouds, { ...there, ...change })).toBe(false);
    const day = { ...clouds, conditions: { ...clouds.conditions, weather: 'daylight' as const } };
    expect(dialogueEligible(day, there)).toBe(true);
    expect(dialogueEligible(day, { ...there, minutes: 1300 })).toBe(false);
  });
  it('has them come up wherever the times do, but not the other weather, nor at a stall', () => {
    const clouds = { ...line({ clouds: ['few'] }), profile: 'weather' as const };
    const calm = { ...line({ weather: 'calm' }), profile: 'weather' as const };
    const there = { ...context, clouds: 'few' as const };
    const asked = { ...there, profiles: ['greeting', 'times'] as const };
    expect(dialogueEligible(clouds, asked)).toBe(true);
    expect(dialogueEligible(calm, asked)).toBe(false);
    expect(dialogueEligible(clouds, { ...there, profiles: ['vendor-order'] })).toBe(false);
  });
  it('speaks of the rain on the mountain anywhere, in the rain too, but not out in that very rain', () => {
    const rain = { ...line({ mountainRain: ['rising', 'high'] }), profile: 'weather' as const };
    const now = { ...context, mountainRain: 'high' as const };
    for (const c of [now, { ...now, rain: 1 }, { ...now, clouds: 'covered' as const }])
      expect(dialogueEligible(rain, c)).toBe(true);
    for (const profiles of [['times'], ['weather']] as const)
      expect(dialogueEligible(rain, { ...now, profiles })).toBe(true);
    for (const change of [
      { mountainRain: undefined },
      { mountainRain: 'sinking' as const },
      { clouds: 'covered' as const, rain: 1 },
      { profiles: ['vendor-order'] as const },
    ])
      expect(dialogueEligible(rain, { ...now, ...change }), JSON.stringify(change)).toBe(false);
    const river = { ...rain, conditions: { ...rain.conditions, anchor: 'river' as const } };
    expect(dialogueEligible(river, now)).toBe(false);
    expect(dialogueEligible(river, { ...now, anchors: ['river'] })).toBe(true);
  });
  it('comes to that rain while it lasts, though there is so much else to say', () => {
    const now = { ...context, mountainRain: 'high' as const };
    const rain = [1, 2].map((i) => ({
      ...line({ mountainRain: ['high'] }, `rain-${i}`),
      profile: 'weather' as const,
    }));
    const others = [
      ...Array.from({ length: 80 }, (_, i) => line(undefined, `plain-${i}`)),
      ...Array.from({ length: 40 }, (_, i) => line({ hours: [0, 1439] }, `hour-${i}`)),
    ];
    let of = 0;
    for (let seed = 0; seed < 300; seed++)
      of += Number(
        new DialogueSelector(seed, [...others, ...rain])
          .choose('talk', now, [])!
          .id.startsWith('rain'),
      );
    expect(of / 300).toBeCloseTo(0.3, 1);
    const selector = new DialogueSelector(4, [...others, ...rain]);
    const said = Array.from({ length: 50 }, () => selector.choose('talk', now, [])!.id);
    expect(said.filter((id) => id.startsWith('rain'))).toHaveLength(2);
  });
  it('has no lovely day and no heat inside a cloud', () => {
    const shaded = { ...context, profiles: ['weather'] as const, shaded: true, sunAltitude: 60 };
    for (const [weather, c] of [
      ['daylight', context],
      ['heat', shaded],
    ] as const) {
      const said = { ...line({ weather }), profile: 'weather' as const };
      expect(dialogueEligible(said, { ...c, clouds: 'covered' }), weather).toBe(true);
      expect(dialogueEligible(said, { ...c, clouds: 'inside' }), weather).toBe(false);
    }
  });
  it('greets no sun that is still behind the mountain', () => {
    const said = { ...line({ weather: 'sunrise' }), profile: 'weather' as const };
    const c = { ...context, profiles: ['weather'] as const, minutes: 370, sunAltitude: 1 };
    expect(dialogueEligible(said, c)).toBe(true);
    expect(dialogueEligible(said, { ...c, clouds: 'shaded' })).toBe(false);
  });
  it('gives the lines of a joker to a joker who begins', () => {
    const joke = line({ trait: 'joker' });
    expect(dialogueEligible(joke, context)).toBe(false);
    expect(dialogueEligible(joke, { ...context, traits: ['joker', undefined] })).toBe(true);
    expect(dialogueEligible(joke, { ...context, traits: ['shy', 'joker'] })).toBe(false);
  });
  it('is picked far more often than its share, but not over and over', () => {
    const few = [line({ months: [12] }, 'dec-1'), line({ clouds: ['few'] }, 'dec-2')];
    const there = { ...on(12), clouds: 'few' as const };
    const chats = [1, 2, 3].map((i) => ({
      ...entries[0]!,
      id: `long-${i}`,
      profile: 'chat' as const,
      turns: 5,
      speakers: [0, 1, 0, 1, 0],
    }));
    const plain = Array.from({ length: 100 }, (_, i) => ({ ...entries[0]!, id: `plain-${i}` }));
    let timed = 0,
      long = 0;
    for (let seed = 0; seed < 300; seed++) {
      const got = new DialogueSelector(seed, [...plain, ...few, ...chats]).choose(
        'talk',
        there,
        [],
      );
      timed += Number(got!.id.startsWith('dec'));
      long += Number(got!.id.startsWith('long'));
    }
    expect(long / 300).toBeCloseTo(0.35, 1);
    expect(timed / 300).toBeCloseTo(0.3, 1);
    const selector = new DialogueSelector(4, [...plain, ...few]);
    const said = Array.from({ length: 50 }, () => selector.choose('talk', there, [])!.id);
    expect(said.filter((id) => id.startsWith('dec'))).toHaveLength(2);
  });
  it('leaves how a talk ends to whoever listened to its last line', () => {
    const [a, b] = [{}, {}];
    const chat: DialogueChoice = { ...entries[0]!, speakers: [0, 1, 0], turns: 3, ends: 'laugh' };
    const both = (slot: number) => [a, b][slot];
    expect(endingOf(chat, both).ends).toEqual({ mood: 'laugh', by: b, with: a });
    expect(endingOf({ ...chat, turns: 2, speakers: [0, 1] }, both).ends?.by).toBe(a);
    expect(endingOf(chat, () => a).ends).toEqual({ mood: 'laugh', by: a });
    expect(endingOf({ ...chat, ends: undefined }, both)).toEqual({});
  });
});
