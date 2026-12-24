import type { DialogueChoice, DialogueWork, EmojiMood } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { EmojiMemory } from './emoji';
import type { LngLatBounds } from './procession';
import { REPAIR_LABELS } from './road-repair';
import { LifeWorld, type LifeEnv, type VisibleAgent } from './simulate';
import type { LifeTap } from './tap';
import { town } from './testing/road-repair';
import { frameOf, NOON, person, sent, thing, worker, WORKS_MOMENTS } from './testing/works-people';
import { WORKS_CUES, WorksCues, worksLines, type WorksFrame } from './works-cues';

const MOMENTS = Object.keys(WORKS_MOMENTS) as DialogueWork[];
/** Every line is called what it is for. */
const LINES = MOMENTS.map((works): DialogueChoice => ({
  ...{ id: works, kind: 'cheer', turns: 1, delivery: 'utterance', speakers: [0] },
  conditions: { works },
}));
const HOURS = { hours: { from: 7, to: 17 }, share: 1 };
const cuesOf = (lines: DialogueChoice[] = LINES, emoji = true, enabled = true) =>
  new WorksCues(
    { collection: HOURS, repairs: HOURS, construction: HOURS },
    { dialogue: lines, enabled },
    new EmojiMemory(),
    emoji,
  );

type Seen = { id: string; what: string; from: number; to: number; who: VisibleAgent };
/** Every bubble there is in so many s, with when it was there and by whom. */
function bubbles(
  cues: WorksCues,
  frame: (clock: number) => WorksFrame,
  seconds = 300,
  each?: (shown: VisibleAgent[], clock: number) => void,
) {
  const seen = new Map<string, Seen>();
  for (let i = 0; i <= seconds * 10; i++) {
    const clock = i / 10,
      now = frame(clock);
    const before = new Set(now.agents.filter(({ speech, emoji }) => speech ?? emoji));
    cues.show(now);
    const shown = now.agents.filter((one) => (one.speech ?? one.emoji) && !before.has(one));
    for (const who of shown) {
      const { id } = (who.speech ?? who.emoji)!;
      const what = who.speech?.exchangeId ?? who.emoji!.mood;
      const one = seen.get(id) ?? { id, what, from: clock, to: clock, who };
      expect(one.what).toBe(what);
      seen.set(id, { ...one, to: clock });
    }
    each?.(shown, clock);
  }
  return [...seen.values()];
}
const whats = (all: Seen[]) => new Set(all.map(({ what }) => what));

describe('what people at the street works say', () => {
  it.each(MOMENTS)('has its words, and a face for when there are none: %s', (moment) => {
    const all = bubbles(cuesOf(), WORKS_MOMENTS[moment]);
    const said = [...whats(all)].filter((what) => MOMENTS.includes(what as DialogueWork));
    expect(said).toContain(moment);
    expect(said.every((one) => one === moment || moment.startsWith('flag-'))).toBe(true);
    expect(all.every(({ who }) => who.people)).toBe(true);
    const faces = bubbles(cuesOf([]), WORKS_MOMENTS[moment]);
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.every(({ who }) => who.emoji)).toBe(true);
    // Words for just any 👍 would not fit what they remark on.
    const fits = ['halt', 'thumbs', 'sorry', 'wave'];
    for (const { what, who } of faces) if (fits.includes(what)) expect(who.emoji!.wordless).toBe(true); // prettier-ignore
    if (moment === 'pouring') expect(faces.some(({ who }) => !who.emoji!.wordless)).toBe(true);
  });

  it('shows words for as long as they take to read', () => {
    const slow = cuesOf([{ id: 'slow', kind: 'cheer', turns: 1, seconds: 4, conditions: { works: 'train-coming' } }]); // prettier-ignore
    const said = bubbles(slow, WORKS_MOMENTS['train-coming']).filter(({ what }) => what === 'slow');
    expect(said.length).toBeGreaterThan(0);
    for (const { from, to } of said) expect(to - from).toBeGreaterThan(3.8);
  });

  it.each(MOMENTS)('is one bubble at a time, with quiet in between: %s', (moment) => {
    const all = bubbles(cuesOf(), WORKS_MOMENTS[moment], 300, (shown) =>
      expect(shown.length).toBeLessThan(2),
    );
    expect(all.length).toBeGreaterThan(3);
    for (const [i, { from, to }] of all.entries()) {
      expect(to - from).toBeLessThan(WORKS_CUES.lasts + 0.05);
      if (i) expect(from - all[i - 1]!.from).toBeGreaterThan(WORKS_CUES.quiet - 0.05);
    }
  });

  it('never says of a sign what it does not show, and says it as it turns', () => {
    // It turns back again after 2 s now and then.
    const signOf = (clock: number) => (clock % 30 < 12 || clock % 30 > 28 ? 'stop' : 'go');
    const fits = { stop: ['flag-stop', 'halt'], go: ['flag-go', 'thumbs'] };
    let turned = -Infinity;
    const all = bubbles(
      cuesOf(),
      (clock) => frameOf(clock, [worker(0, signOf(clock))]),
      900,
      ([one], clock) => {
        if (signOf(clock) !== signOf(clock - 0.1)) turned = clock;
        const what = one?.speech?.exchangeId ?? one?.emoji?.mood;
        if (Object.values(fits).flat().includes(what!)) {
          expect(fits[signOf(clock)]).toContain(what);
          expect(clock - turned).toBeLessThan(WORKS_CUES.turned + WORKS_CUES.lasts);
        }
      },
    );
    for (const one of Object.values(fits).flat()) expect(whats(all)).toContain(one);
  });

  it('is nothing about a sign that turned while nobody looked', () => {
    const cues = cuesOf();
    cues.show(frameOf(0, [worker(0, 'go')]));
    const later = frameOf(5, [worker(0, 'stop')]);
    cues.show(later);
    expect(later.agents[0]).not.toHaveProperty('speech');
    expect(later.agents[0]).not.toHaveProperty('emoji');
  });

  it('is not that they are nearly done while the roller comes in and nobody works yet', () => {
    const roller = thing(9, { kind: 'vehicle', vehicle: 'roller' });
    const all = bubbles(cuesOf(), (clock) => frameOf(clock, [worker(1), roller]));
    expect(whats(all)).not.toContain('nearly-done');
  });

  it('is about a train before it is there, and then children only wave', () => {
    const comes = 12;
    const all = bubbles(cuesOf(), (clock) =>
      WORKS_MOMENTS[clock < comes ? 'train-coming' : 'train-passing'](clock),
    );
    expect(all[0]!.what).toBe('train-coming');
    const [early, late] = [true, false].map((yes) =>
      all.filter(({ from }) => from < comes === yes),
    );
    for (const { to, what } of early!)
      expect([to < comes, ['train-coming', 'happy', 'playful']]).toEqual([true, expect.arrayContaining([what])]); // prettier-ignore
    expect(whats(late!)).toEqual(new Set(['train-passing', 'wave', 'happy']));
    for (const { what, who } of late!)
      expect(who.people![0]!.figure).toBe(what === 'train-passing' ? 'adult' : 'child');
  });

  it('is nothing about a train from who waves for a boat, or after a car they pushed', () => {
    const waves = () => [sent(person(0), { pose: 'wave' }, true)];
    expect(bubbles(cuesOf(), (clock) => frameOf(clock, [], waves()))).toEqual([]);
    const wavers = new Map([[sent(person(0)).looks, false]]);
    expect(bubbles(cuesOf(), (clock) => frameOf(clock, [], waves(), { wavers }))).toEqual([]);
  });

  it('is about how they are otherwise: by the weather, the hour and what they do', () => {
    const digs = (env: Partial<LifeEnv>) =>
      whats(
        bubbles(
          cuesOf([]),
          (clock) => frameOf(clock, [worker(1, 'dig')], [], { env: { ...NOON, ...env } }),
          900,
        ),
      );
    const early: EmojiMood[] = ['coffee', 'working'];
    expect(digs({ minutes: 450 })).toEqual(new Set(early));
    expect(digs({ sunAltitude: 70 })).toEqual(new Set(['hot', 'melting', 'working']));
    expect(digs({ minutes: 16 * 60 })).toEqual(new Set(['tired', 'working']));
    expect(digs({ minutes: 15 * 60, rain: 0.8 })).toContain('rained');
    // The same face again only after a while.
    const faces = bubbles(cuesOf([]), (clock) => frameOf(clock, [worker(1, 'dig')]), 900);
    for (const [i, { from }] of faces.entries())
      if (i) expect(from - faces[i - 1]!.from).toBeGreaterThan(WORKS_CUES.still - 0.05);
    // Whoever only stands there has time for the small things of an ordinary day.
    const leans = whats(bubbles(cuesOf(), (clock) => frameOf(clock, [worker(1, 'lean')]), 900));
    expect(leans).toContain('phone');
    expect(leans).not.toContain('working');
  });
});

describe('when they keep quiet', () => {
  const all = (cues: WorksCues) =>
    MOMENTS.flatMap((moment) => bubbles(cues, WORKS_MOMENTS[moment], 120));

  it('is with what is switched off, or what the city has no words for', () => {
    for (const cues of [cuesOf([]), cuesOf(LINES, true, false)])
      expect(all(cues).some(({ who }) => who.speech)).toBe(false);
    const words = all(cuesOf(LINES, false));
    expect(words.length).toBeGreaterThan(MOMENTS.length);
    expect(words.every(({ who }) => who.speech)).toBe(true);
    expect(all(cuesOf([], false))).toEqual([]);
    expect(worksLines([{ id: 'viva', kind: 'cheer', turns: 1, conditions: { occasions: ['mass'] } }]).size).toBe(0); // prettier-ignore
  });

  it('is while others speak, or have something to show already', () => {
    const speech = { id: 'a', exchangeId: 'talk', line: 0 },
      emoji = { id: 'b', subject: 'person', mood: 'love' } as const;
    const others = (speeches: number, emojis: number) => [
      ...Array.from({ length: speeches }, (_, i) => person(i, { speech })),
      ...Array.from({ length: emojis }, (_, i) => person(i, { emoji })),
    ];
    const among = (speeches: number, emojis: number, from = 0) =>
      bubbles(cuesOf(), (clock) => {
        const works = frameOf(clock, [worker(1, 'rake', { builds: true })]).agents;
        return frameOf(clock, [...works], [], {}, clock < from ? [] : others(speeches, emojis));
      });
    const { speeches, emojis } = WORKS_CUES;
    expect(among(speeches, emojis)).toEqual([]);
    expect(among(0, emojis).every(({ who }) => who.speech)).toBe(true);
    expect(among(speeches, 0).every(({ who }) => who.emoji)).toBe(true);
    // Theirs make room at once for others who begin later.
    const [first] = among(0, 0);
    const cut = among(speeches, emojis, first!.from + 1);
    expect(cut).toHaveLength(1);
    expect(cut[0]!.to).toBeLessThan(first!.from + 1);
    // Nor does one of a crew begin while another has a bubble, or right after that.
    const mates = (clock: number) =>
      frameOf(clock, [worker(1, 'dig', clock < 60 ? { emoji } : {}), worker(2, 'dig')]);
    const [next] = bubbles(cuesOf(), mates);
    expect(next!.from).toBeGreaterThan(60 + WORKS_CUES.quiet - WORKS_CUES.lasts - 0.2);
  });

  it('is while the days fly by to another month, for a crew that is shown that far on', () => {
    for (const rest of [{ builds: true as const }, { builds: undefined }]) {
      const day = (clock: number) => frameOf(clock, [worker(1, 'dig', rest)]);
      const from = bubbles(cuesOf([]), day)[0]!.from + 0.5;
      const flies = (clock: number) => clock >= from && clock < from + 1;
      // Those who build go on, and those who mend the road are gone till then.
      const month = (clock: number) =>
        rest.builds || !flies(clock) ? day(clock) : frameOf(clock, []);
      const [cut] = bubbles(cuesOf([]), (clock) => ({ ...month(clock), flying: flies(clock) }));
      expect(cut!.to).toBeLessThan(from);
      expect(bubbles(cuesOf([]), (clock) => ({ ...day(clock), flying: true }))).toEqual([]);
    }
    // The garbage truck is today's.
    const round = WORKS_MOMENTS['truck-here'];
    expect(bubbles(cuesOf(), (clock) => ({ ...round(clock), flying: true }))).not.toEqual([]);
  });

  /** A neighbor on the way to the truck, until they have put their bag down or stand in line. */
  const neighbor = ({
    down = Infinity,
    stands = Infinity,
    mood,
  }: {
    down?: number;
    stands?: number;
    mood?: EmojiMood;
  }) => {
    // prettier-ignore
    const truck = thing(0, { kind: 'vehicle', vehicle: 'garbagetruck' });
    const { owner, looks } = sent(person(9), { bag: true });
    return (clock: number) => {
      const bag = clock < down;
      if (!bag) delete owner.sent.bag;
      owner.pause = Number(clock >= stands && clock < stands + 5);
      const agent = person(9, {
        ...{ ...(bag && { bag }), ahead: [8 / 111_320, 0] },
        ...(!bag && mood && { emoji: { id: 'tap', subject: 'person', mood } }),
      });
      const loader = sent(worker(3, 'load'), { work: 'load' });
      return frameOf(clock, [], [{ owner, looks, agent }, loader], {}, [truck]);
    };
  };
  const news = ['truck-here', 'sorry'];

  it('is not over the moment they put their bag down, but makes room for an answer', () => {
    const [first] = bubbles(cuesOf(), neighbor({ down: 0.5 }), 5);
    expect(news).toContain(first!.what);
    expect(first!.to).toBeGreaterThan(WORKS_CUES.lasts - 0.2);
    const answered = neighbor({ down: 0.5, mood: 'wave' });
    const cues = cuesOf();
    for (let clock = 0; clock < 2; clock += 0.1) {
      const frame = answered(clock);
      cues.show(frame);
      const [{ speech, emoji }] = [...frame.owners.values()] as [VisibleAgent];
      expect(emoji?.id === 'tap').toBe(clock >= 0.5);
      expect(!!speech && !!emoji).toBe(false);
    }
  });

  it('is of a truck that is here, once they have stood in line for it', () => {
    const says = (stands?: number) =>
      bubbles(cuesOf(), neighbor({ stands }), 60).filter(({ what }) => news.includes(what));
    expect(says()[0]!.from).toBe(0);
    expect(says(0)).toEqual([]);
  });

  it('is not of anyone who directs the traffic next to a truck', () => {
    const [look] = person(0).people!;
    const enforcer = (clock: number) => {
      const agent = person(3, { work: 'halt', people: [{ ...look!, kind: 'enforcer' }] });
      const truck = thing(0, { kind: 'vehicle', vehicle: 'garbagetruck' });
      return frameOf(clock, [], [sent(agent, { work: 'halt' }, true)], {}, [truck]);
    };
    expect(bubbles(cuesOf(), enforcer)).toEqual([]);
  });

  it('is thanks from one of the crew who takes a bag to the truck, not that they are late', () => {
    const { agent, ...one } = sent(worker(1, undefined, { ahead: [0, 0] }), { bag: true });
    const truck = thing(0, { kind: 'vehicle', vehicle: 'garbagetruck' });
    const carries = (clock: number) =>
      frameOf(clock, [], [{ ...one, agent: { ...agent } }], {}, [truck]);
    const said = whats(bubbles(cuesOf(), carries));
    expect(said).toContain('bag-taken');
    for (const what of news) expect(said).not.toContain(what);
  });

  it('is outside of the view, and where nobody works', () => {
    const [lng, lat] = [1, 1];
    const bounds = [lng, lat, lng + 1, lat + 1] as LngLatBounds;
    for (const moment of MOMENTS)
      expect(bubbles(cuesOf(), (clock) => ({ ...WORKS_MOMENTS[moment](clock), bounds }))).toEqual([]); // prettier-ignore
    const things = [thing(3, { prop: 'works', works: { kind: 'pit', length: 3, width: 1 } })];
    expect(bubbles(cuesOf(), (clock) => frameOf(clock, things, [], {}, [person(2)]))).toEqual([]);
  });
});

describe('a road crew in the city', () => {
  const env = { today: 20_811, minutes: 600, rain: 0 };
  function city() {
    const { tile, geo } = town();
    const greeting: DialogueChoice = {
      ...{ id: 'hello', kind: 'greet', period: 'morning', profile: 'greeting', turns: 1 },
      ...{ delivery: 'utterance', speakers: [0] },
    };
    const world = new LifeWorld(undefined, undefined, { dialogue: [...LINES, greeting] });
    world.enableTaps();
    world.sync([{ key: 'practice', tile, life: geo }]);
    const life = world.resident('practice')!;
    life.movers.length = life.pending.length = life.gatherers.length = life.parked.length = 0;
    world.setWorks({ repairs: HOURS });
    const step = (tap?: LifeTap, now: Partial<typeof env> = {}) =>
      // prettier-ignore
      world.step(0.1, undefined, 19, undefined, undefined, { ...env, ...now }, 1, 1.8, 1, undefined, undefined, undefined, tap && [tap]);
    const show = (zoom = 19) => world.visible(zoom, 1, [0, 0]);
    /** Clicks on the first of the crew, and has them answer. */
    const click = () => {
      const agents = show();
      const agent = agents.findIndex(({ fieldLabel }) => fieldLabel === REPAIR_LABELS.worker);
      const { lng, lat, drawSeed } = agents[agent]!;
      const { frame } = world.tapSources!;
      step({ id: 1, generation: 1, frame, agent, at: [lng, lat], pointer: 'mouse', cellMeters: 1 });
      return {
        reply: world.tapReceipts![0]!.reply,
        them: show().find((one) => one.drawSeed === drawSeed)!,
      };
    };
    for (let i = 0; i < 30; i++) step();
    return { world, step, show, click };
  }
  const ours = (agents: VisibleAgent[]) =>
    agents.filter(({ speech, emoji }) => (speech ?? emoji)?.id.startsWith('works:'));

  it('shows how it is from where bubbles are, and only in today’s city', () => {
    const { step, show } = city();
    const seen = (now: Partial<Record<'today', undefined>> = {}, zoom = 19) => {
      let most = 0;
      for (let i = 0; i < 300; i++) {
        step(undefined, now);
        if (i % 5) continue;
        most = Math.max(most, ours(show(zoom)).length);
      }
      return most;
    };
    expect(seen({}, 17.9)).toBe(0);
    expect(seen()).toBe(1);
    expect(seen({ today: undefined })).toBe(0);
  });

  it('answers a click as anyone does: with a greeting, then with less and less patience', () => {
    const { click, step, show, world } = city();
    const first = click();
    expect(first.reply).toEqual({ mood: 'wave', temper: 0 });
    expect(first.them.speech?.exchangeId).toBe('hello');
    for (const mood of ['sideeye', 'angry', 'furious'] as const) {
      const { reply, them } = click();
      expect([reply!.mood, them.emoji?.mood, them.speech]).toEqual([mood, mood, undefined]);
    }
    for (let i = 0; i < 100; i++) step();
    expect(show().some(({ emoji }) => emoji?.mood === 'furious')).toBe(false);
    world.setWorks(undefined);
    step();
    expect(ours(show())).toEqual([]);
  });
});
