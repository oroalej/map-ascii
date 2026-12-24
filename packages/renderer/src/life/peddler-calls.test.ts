import { expect, it } from 'vitest';
import type { DialogueChoice } from '@atlas/shared';
import { PeddlerCaller } from './peddler-calls';
import { peddlerFixture, peddlerConfig, peddlerWeather } from './testing/peddlers';
const choices: DialogueChoice[] = [
  {
    id: 'plain',
    kind: 'talk',
    profile: 'peddler-call',
    delivery: 'utterance',
    speakers: [0],
    turns: 1,
  },
  {
    id: 'hot',
    kind: 'talk',
    profile: 'peddler-call',
    delivery: 'utterance',
    speakers: [0],
    turns: 1,
    conditions: { weather: 'heat' },
  },
  {
    id: 'hover',
    kind: 'talk',
    profile: 'peddler-call',
    delivery: 'utterance',
    speakers: [0],
    turns: 1,
    conditions: { event: 'hover' },
  },
  {
    id: 'leave',
    kind: 'talk',
    profile: 'peddler-call',
    delivery: 'utterance',
    speakers: [0],
    turns: 1,
    conditions: { event: 'leaving' },
  },
];
function owner() {
  const { population } = peddlerFixture();
  population.step(0, peddlerWeather, 0);
  return population.owners[0]!;
}
it('calls at every voice stop with event, weather and plain priority; leaves once', () => {
  const p = owner(),
    caller = new PeddlerCaller(choices);
  caller.step(p, 0, peddlerWeather, true, false);
  for (let i = 0; i < 4; i++) {
    p.callToken++;
    caller.step(p, 4, peddlerWeather, true, false);
    expect(caller.cue(p)?.exchangeId).toBe('plain');
  }
  p.callToken++;
  caller.step(p, 4, { ...peddlerWeather, minutes: 780, sunAltitude: 60 }, true, false);
  expect(caller.cue(p)?.exchangeId).toBe('hot');
  caller.step(p, 4, peddlerWeather, true, true);
  expect(caller.cue(p)?.exchangeId).toBe('hover');
  p.leaving = true;
  caller.step(p, 1, peddlerWeather, true, true);
  expect(caller.cue(p)?.exchangeId).toBe('leave');
  caller.step(p, 4, peddlerWeather, true, false);
  expect(caller.cue(p)).toBeUndefined();
  p.callToken++;
  caller.step(p, 1, peddlerWeather, true, true);
  expect(caller.cue(p)).toBeUndefined();
});
it('shows a call for as long as its words take', () => {
  const p = owner(),
    [plain] = choices.filter(({ id }) => id === 'plain'),
    caller = new PeddlerCaller([{ ...plain!, seconds: 4 }]);
  caller.step(p, 0, peddlerWeather, true, false);
  p.callToken++;
  caller.step(p, 1, peddlerWeather, true, false);
  caller.step(p, 3.9, peddlerWeather, true, false);
  expect(caller.cue(p)?.exchangeId).toBe('plain');
  caller.step(p, 0.2, peddlerWeather, true, false);
  expect(caller.cue(p)).toBeUndefined();
});
it('hover is entry-only, has its own eight-second cooldown and advances while physically held', () => {
  const p = owner(),
    caller = new PeddlerCaller(choices);
  caller.step(p, 0, peddlerWeather, true, true);
  const id = caller.cue(p)!.id;
  caller.step(p, 4, peddlerWeather, true, true);
  expect(caller.cue(p)).toBeUndefined();
  caller.step(p, 0, peddlerWeather, true, false);
  caller.step(p, 1, peddlerWeather, true, true);
  expect(caller.cue(p)).toBeUndefined();
  caller.step(p, 0, peddlerWeather, true, false);
  caller.step(p, 3, peddlerWeather, true, true);
  expect(caller.cue(p)!.id).not.toBe(id);
  caller.step(p, 1, peddlerWeather, false, true);
  expect(caller.cue(p)).toBeUndefined();
  const { population } = peddlerFixture([{ ...peddlerConfig, perTile: 1 }]);
  population.step(0, { ...peddlerWeather, zoom: 19 }, 0);
  const held = population.owners[0]!;
  population.context.held = () => true;
  const visible = population.visible(held, peddlerWeather);
  population.step(
    1,
    { ...peddlerWeather, zoom: 19, pointer: { lngLat: [visible.lng, visible.lat], cellMeters: 1 } },
    0,
  );
  expect(population.caller.state(held).serial).toBe(1);
  expect(held.effectClock).toBe(0);
  population.step(4, { ...peddlerWeather, zoom: 19 }, 0);
  expect(population.caller.cue(held)).toBeUndefined();
});
it('bell voice frequency is near one in three without simulation RNG draws', () => {
  const p = owner();
  p.config = { ...p.config, call: 'bell' };
  const caller = new PeddlerCaller(choices);
  const physical = p.rng;
  let voiced = 0;
  for (let i = 0; i < 300; i++) {
    p.callToken++;
    caller.step(p, 4, peddlerWeather, true, false);
    voiced += Number(!!caller.cue(p));
  }
  expect(voiced).toBeGreaterThan(70);
  expect(voiced).toBeLessThan(130);
  expect(p.rng).toBe(physical);
});

it('shouts as it goes, soon after it came into view and then every few seconds', () => {
  const p = owner();
  // A bell vendor too: it is the phrase that tells them from afar.
  p.config = { ...p.config, call: 'bell' };
  const caller = new PeddlerCaller(choices);
  const starts: number[] = [];
  let last: string | undefined;
  for (let i = 0; i < 600; i++) {
    caller.step(p, 0.1, peddlerWeather, true, false);
    const cue = caller.cue(p);
    if (cue && cue.id !== last) starts.push(i / 10);
    last = cue?.id;
    if (cue) expect(cue.exchangeId).toBe('plain');
  }
  expect(starts[0]).toBeLessThan(3);
  expect(starts.length).toBeGreaterThanOrEqual(5);
  for (const [i, at] of starts.slice(1).entries()) {
    // 3 s of a bubble, then 4 to 8 s of peace.
    expect(at - starts[i]!).toBeGreaterThan(6.8);
    expect(at - starts[i]!).toBeLessThan(11.3);
  }
  // They are heard with it, but no stop and no emoji comes of it.
  const { shouts, serial } = caller.state(p);
  expect([shouts, serial, p.callToken]).toEqual([starts.length, 0, 0]);
});
it('does not shout out of view, in the rain without cover, or on the way home, and less often while serving', () => {
  const shouts = (
    change: (p: ReturnType<typeof owner>) => void,
    more = {},
    seen = true,
    steps = 200,
  ) => {
    const p = owner(),
      caller = new PeddlerCaller(choices);
    change(p);
    for (let i = 0; i < steps; i++)
      caller.step(p, 0.1, { ...peddlerWeather, ...more }, seen, false);
    return caller.state(p).shouts;
  };
  const same = () => {};
  expect(shouts(same)).toBeGreaterThan(1);
  expect(shouts(same, {}, false)).toBe(0);
  expect(shouts(same, { wet: true, rain: 0.5 })).toBe(0);
  expect(shouts((p) => (p.leaving = true))).toBe(0);
  const serving = shouts((p) => (p.stand = {} as typeof p.stand), {}, true, 1200);
  expect(serving).toBeGreaterThan(5);
  expect(serving).toBeLessThan(shouts(same, {}, true, 1200));
});
