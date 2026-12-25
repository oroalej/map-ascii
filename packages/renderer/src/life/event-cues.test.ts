import { expect, it } from 'vitest';
import {
  assignEventCues,
  EVENT_CUES,
  EVENT_MOODS,
  eventCheers,
  hushNearImages,
} from './event-cues';
import { identifyEventActor } from './event-actors';
import { ProcessionGlyph } from './procession-glyphs';
import type { VisibleAgent } from './simulate';

const people = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    identifyEventActor<VisibleAgent>(
      { kind: 'person', lng: 0, lat: 0, flap: 0 },
      `procession/test/devotee/${i}`,
    ),
  );
const cues = (agents: VisibleAgent[]) =>
  agents.map((a) => (a.speech ? `say ${a.speech.exchangeId}` : a.emoji ? a.emoji.mood : '-'));
const clear = (agents: VisibleAgent[]) => {
  for (const a of agents) {
    delete a.speech;
    delete a.emoji;
  }
};

it('gives a small, rotating share of an event’s people its moods and cheers', () => {
  const crowd = people(2000),
    cheers = ['cheer-a', 'cheer-b'];
  assignEventCues(crowd, 'procession', 100, { cheers, emoji: true });
  const first = cues(crowd);
  const reacting = first.filter((c) => c !== '-').length / crowd.length;
  expect(reacting).toBeGreaterThan(EVENT_CUES.share * 0.6);
  expect(reacting).toBeLessThan(EVENT_CUES.share * 1.4);
  const spoken = first.filter((c) => c.startsWith('say ')).length;
  expect(spoken).toBeGreaterThan(0);
  expect(spoken).toBeLessThan(first.filter((c) => c !== '-').length);
  expect(new Set(first.filter((c) => c.startsWith('say ')))).toEqual(
    new Set(['say cheer-a', 'say cheer-b']),
  );
  const moods = new Set(EVENT_MOODS.procession.map((m) => m.mood));
  expect(
    first.filter((c) => c !== '-' && !c.startsWith('say ')).every((c) => moods.has(c as never)),
  ).toBe(true);
  // The same moment always gives the same cues; a cue lasts its turn, then others react.
  clear(crowd);
  assignEventCues(crowd, 'procession', 100, { cheers, emoji: true });
  expect(cues(crowd)).toEqual(first);
  clear(crowd);
  assignEventCues(crowd, 'procession', 100.5, { cheers, emoji: true });
  const soon = cues(crowd);
  expect(soon.filter((c, i) => c === first[i]).length).toBeGreaterThan(crowd.length * 0.9);
  clear(crowd);
  assignEventCues(crowd, 'procession', 100 + EVENT_CUES.window * 3, { cheers, emoji: true });
  expect(cues(crowd)).not.toEqual(first);
});

it('leaves objects, crews, vehicles and unidentified people alone, and respects emoji off', () => {
  const others: VisibleAgent[] = [
    identifyEventActor({ kind: 'person', lng: 0, lat: 0, flap: 0, prop: 'event', glyph: '#' }, 'a'),
    identifyEventActor({ kind: 'person', lng: 0, lat: 0, flap: 0, aboard: true }, 'b'),
    identifyEventActor({ kind: 'vehicle', lng: 0, lat: 0, flap: 0, vehicle: 'car' }, 'c'),
    { kind: 'person', lng: 0, lat: 0, flap: 0 },
    // The images themselves.
    ...Array.from(
      { length: 8 },
      (_, i) =>
      identifyEventActor({ kind: 'person', lng: 0, lat: 0, flap: 0, glyph: ProcessionGlyph.andas }, `d${i}`), // prettier-ignore
    ),
  ];
  for (let clock = 0; clock < 600; clock += 1)
    assignEventCues(others, 'parade', clock, { cheers: ['cheer-a'], emoji: true });
  expect(others.every((a) => !a.speech && !a.emoji)).toBe(true);
  // Without emoji, only the cheers remain; without cheers either, nothing.
  const crowd = people(2000);
  assignEventCues(crowd, 'mass', 40, { cheers: ['cheer-amen'], emoji: false });
  expect(crowd.some((a) => a.speech)).toBe(true);
  expect(crowd.some((a) => a.emoji)).toBe(false);
  clear(crowd);
  assignEventCues(crowd, 'mass', 40, { cheers: [], emoji: false });
  expect(crowd.some((a) => a.speech || a.emoji)).toBe(false);
});

it('keys river bank people by their candle seed', () => {
  const bank = Array.from({ length: 2000 }, (_, i): VisibleAgent => ({
    kind: 'person',
    lng: 0,
    lat: 0,
    flap: 0,
    candleSeed: i * 7919,
  }));
  assignEventCues(bank, 'fluvial', 12, { cheers: [], emoji: true });
  const moods = new Set(EVENT_MOODS.fluvial.map((m) => m.mood));
  const shown = bank.filter((a) => a.emoji);
  expect(shown.length).toBeGreaterThan(0);
  expect(
    shown.every((a) => moods.has(a.emoji!.mood) && a.emoji!.id.startsWith('event:seed:')),
  ).toBe(true);
});

it('collects each event’s cheers from the dialogue choices', () => {
  const byEvent = eventCheers([
    { id: 'look-x', kind: 'look', turns: 1 },
    {
      id: 'cheer-v',
      kind: 'cheer',
      turns: 1,
      conditions: { occasions: ['procession', 'fluvial'] },
    },
    { id: 'cheer-amen', kind: 'cheer', turns: 1, conditions: { occasions: ['mass'] } },
  ]);
  expect(byEvent).toEqual({
    procession: ['cheer-v'],
    fluvial: ['cheer-v'],
    parade: [],
    mass: ['cheer-amen'],
  });
});

it('keeps those round an image silent, so that no bubble covers it', () => {
  const image = identifyEventActor<VisibleAgent>(
    { kind: 'person', lng: 0, lat: 0, flap: 0, glyph: ProcessionGlyph.andas },
    'image',
  );
  const crowd = people(400);
  crowd.forEach((agent, i) => (agent.lat = i % 2 ? 0.00005 : 0.001));
  assignEventCues([image, ...crowd], 'procession', 100, { cheers: ['cheer-a'], emoji: true });
  const reacts = crowd.filter(({ speech, emoji }) => speech ?? emoji);
  expect(reacts.length).toBeGreaterThan(0);
  expect(reacts.every(({ lat }) => lat === 0.001)).toBe(true);
});

it('lets nobody chat or joke who passes close by an image, unless they were clicked', () => {
  const image = identifyEventActor<VisibleAgent>(
    { kind: 'person', lng: 0, lat: 0, flap: 0, glyph: ProcessionGlyph.andas, event: true },
    'image',
  );
  const walker = (lat: number, over: Partial<VisibleAgent> = {}): VisibleAgent => ({
    ...{ kind: 'person', lng: 0, lat, flap: 0 },
    emoji: { id: 'w', subject: 'person', mood: 'laugh' },
    speech: { id: 'w', exchangeId: 'joke', line: 0 },
    ...over,
  });
  const poked = { id: 'p', subject: 'person', mood: 'laugh', poke: true } as const;
  const asked = { id: 'q', exchangeId: 'answer', line: 0, asked: true } as const;
  const [near, far, clicked, answers] = [
    walker(0.00005),
    walker(0.001),
    walker(0.00005, { emoji: poked, speech: undefined }),
    walker(0.00005, { speech: asked }),
  ];
  hushNearImages([image, near, far, clicked, answers], [image]);
  expect([near.speech, near.emoji]).toEqual([undefined, undefined]);
  expect(far.speech && far.emoji).toBeDefined();
  expect(clicked.emoji).toBe(poked);
  expect(answers.speech).toBe(asked);
});
