import type { DialogueChoice, FestiveTopic } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import { Festive, FESTIVE } from './festive';
import { BUBBLES, type BubbleTopic } from './festive/bubbles';
import { eventOf, frameOf, place, seasonOf, viewOf } from './festive/stage.test-utils';
import type { FestiveTapKind, Festivity } from './festive/types';
import type { VisibleAgent } from './life/simulate';

function part(over: Partial<Festivity> = {}) {
  const clear = vi.fn<() => void>();
  const of = { on: () => true, draw: vi.fn(), clear, ...over };
  return { of, clear, make: () => of };
}
/** The shaders that lay the picture on the map take a moment to be ready. */
const ready = vi.hoisted(() => ({ now: false }));
vi.mock('./stage-pass', () => ({
  stageReady: () => ready.now,
  stageView: () => viewOf(),
  layStage: () => {},
}));
const candle = 'river-candle' as FestiveTapKind;

describe('Festive', () => {
  it('draws only what is on, a few pictures a second, and all of a view that moves', () => {
    const [on, off] = [part(), part({ on: () => false })];
    const festive = new Festive([on.make, off.make]);
    expect(festive.busy).toBe(false);
    festive.update(frameOf({ time: 1 }));
    expect(festive.busy).toBe(true);
    expect(festive.compose(viewOf())).toBe(true);
    festive.update(frameOf({ time: 1 + 0.1 / FESTIVE.rate }));
    expect(festive.compose(viewOf())).toBe(false);
    expect(festive.compose({ ...viewOf(), base: [1, 0] })).toBe(true);
    festive.update(frameOf({ time: 1 + 1.1 / FESTIVE.rate }));
    expect(festive.compose(viewOf())).toBe(true);
    expect(on.of.draw).toHaveBeenCalledTimes(3);
    expect(off.of.draw).not.toHaveBeenCalled();
  });

  it('forgets when another event or season begins, or all of it is over', () => {
    const one = part();
    const festive = new Festive([one.make]);
    festive.update(frameOf({ event: eventOf('fluvial', 0.1) }));
    one.clear.mockClear();
    festive.update(frameOf({ event: eventOf('fluvial', 0.2) }));
    expect(one.clear).not.toHaveBeenCalled();
    festive.update(frameOf({ season: seasonOf('christmas') }));
    expect(one.clear).toHaveBeenCalledTimes(1);
    festive.update(undefined);
    expect(one.clear).toHaveBeenCalledTimes(2);
    expect(festive.busy).toBe(false);
    expect(festive.sounds).toEqual([]);
    expect(festive.seen).toEqual([]);
  });

  it('gives a click to what lies on top, and to nothing that is not on', () => {
    const under = part({ tap: vi.fn(() => candle) });
    const over = part({ tap: vi.fn((): FestiveTapKind | undefined => undefined) });
    const off = part({ on: () => false, tap: vi.fn(() => candle) });
    const festive = new Festive([under.make, over.make, off.make]);
    const click = { at: place(1, 1) };
    expect(festive.tap(click)).toBeUndefined();
    festive.update(frameOf());
    expect(festive.tap(click)).toBe(candle);
    expect(over.of.tap).toHaveBeenCalledTimes(1);
    expect(off.of.tap).not.toHaveBeenCalled();
  });

  it('takes over whoever a part draws itself, once its picture is on the map', () => {
    const [ours, theirs] = [{ event: true }, {}] as unknown as VisibleAgent[];
    const festive = new Festive([part({ draws: ({ event }) => !!event }).make, part().make]);
    const draw = () => festive.draw(...([] as unknown as Parameters<Festive['draw']>));
    const left = () => [ours!, theirs!].filter((agent) => !festive.draws(agent));
    festive.update(frameOf());
    draw();
    expect(left()).toEqual([ours, theirs]);
    ready.now = true;
    draw();
    expect(left()).toEqual([theirs]);
    festive.update(undefined);
    expect(left()).toEqual([ours, theirs]);
  });

  it('has the people on the screen say what the pack has on it, a few at a time', () => {
    const at = place(5, 5);
    const says = (id: string, topic: BubbleTopic, turn = 0) => ({ id, at, topic, turn });
    const bubbles = [
      { ...says('far', 'undas'), at: place(-50, 5) },
      ...[says('a', 'undas'), says('b', 'undas', 1), says('c', 'fiesta')],
      ...[1, 2, 3, 4].map((n) => ({ id: `m${n}`, at, mood: 'pray' as const })),
    ];
    const festive = new Festive([part({ bubbles: () => bubbles }).make]);
    const line = (id: string, festive: FestiveTopic): DialogueChoice => ({
      ...{ id, kind: 'cheer', period: undefined, turns: 1, conditions: { festive: [festive] } },
    });
    const pack = [line('one', 'undas'), line('two', 'undas'), line('three', 'carols')];
    expect(festive.bubbles(pack)).toEqual([]);
    festive.update(frameOf());
    const told = festive.bubbles(pack);
    expect(told.slice(0, 3)).toEqual([
      { id: 'a', at, exchangeId: 'one' },
      { id: 'b', at, exchangeId: 'two' },
      { id: 'm1', at, mood: 'pray' },
    ]);
    expect(told).toHaveLength(BUBBLES);
    expect(festive.bubbles(undefined).every((bubble) => 'mood' in bubble)).toBe(true);
  });
});

it("leaves a procession's boats and a parade's bands to their own parts, and the crowd to the crowd", () => {
  const festive = new Festive();
  const boat = { kind: 'boat', event: true, vehicle: 'voyador', lng: place(75, 50)[0], lat: place(75, 50)[1], ahead: place(76, 50) } as unknown as VisibleAgent; // prettier-ignore
  const event = eventOf('fluvial', 0.5, {
    ...{ route: [place(0, 50), place(100, 50)], banks: [[20, 20], [20, 20]] }, // prettier-ignore
    ...{ length_m: 100, width_m: 20, departure_m: 0, landing_m: 100 },
  });
  festive.update(frameOf({ event, agents: [boat], zoom: 19 }));
  expect(festive.tap({ at: place(75, 50), agent: boat, ground: 'water' })).toBe('river-boat');
  expect(festive.tap({ at: place(75, 20), crowd: true })).toBe('street-wave');
});

it('draws anew what a click or another hour changes while its clock stands still', () => {
  const festive = new Festive([part({ tap: () => candle }).make]);
  const compose = () => festive.compose(viewOf());
  festive.update(frameOf());
  expect([compose(), compose()]).toEqual([true, false]);
  festive.tap({ at: place(1, 1) });
  expect([compose(), compose()]).toEqual([true, false]);
  festive.update(frameOf({ minutes: 22 * 60 }));
  expect(compose()).toBe(true);
});
