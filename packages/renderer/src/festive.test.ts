import type { DialogueChoice, FestiveTopic } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import { Festive, FESTIVE } from './festive';
import { BUBBLES, type BubbleTopic } from './festive/bubbles';
import { eventOf, frameOf, place, seasonOf, viewOf } from './festive/stage.test-utils';
import type { FestiveClick, FestiveTapKind, Festivity } from './festive/types';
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
  glidesIn: () => false,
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
    // An event's own people are still there to be clicked, unlike those who only made room.
    expect(festive.conceals(ours!)).toBe(false);
    festive.update(undefined);
    expect(left()).toEqual([ours, theirs]);

    const crowd = new Festive([part({ anyone: true, draws: () => true }).make]);
    crowd.update(frameOf());
    crowd.draw(...([] as unknown as Parameters<Festive['draw']>));
    expect([crowd.draws(theirs!), crowd.conceals(theirs!)]).toEqual([true, true]);
    crowd.update(undefined);
    expect(crowd.conceals(theirs!)).toBe(false);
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

describe('on a map that leans', () => {
  const lean = { middle: [50, 90], each: 0.006 } as const;
  /** Somebody at one place, who stands up once that is loaded. */
  const at = place(50.5, 21);
  const taps: FestiveClick[] = [];
  const someone = () =>
    part({
      stands: true,
      draw: (stage) => void stage.stand?.relief.at(...stage.spot([...at])).dot(6, '@', 0xffffff),
      tap: (click) => (taps.push(click), candle),
      bubbles: () => [
        { id: 'a', at, mood: 'pray' },
        { id: 'b', at, mood: 'pray', high: 9 },
      ],
    });

  it('loads what stands up only where it leans, and up close', async () => {
    const due = vi.fn<() => void>();
    const festive = new Festive([someone().make], due);
    festive.update(frameOf());
    festive.compose(viewOf());
    festive.compose({ ...viewOf(100, 50, 2, 4), tilt: lean });
    expect(festive.fetched).toBeUndefined();
    expect(festive.bubbles(undefined).some((bubble) => 'high' in bubble)).toBe(false);
    festive.compose({ ...viewOf(), tilt: lean });
    expect(due).not.toHaveBeenCalled();
    await festive.fetched;
    expect(due).toHaveBeenCalledTimes(1);
    expect(festive.compose({ ...viewOf(), tilt: lean })).toBe(true);
    festive.update(frameOf());
    const [one, other] = festive.bubbles(undefined);
    expect(one!.high).toBeGreaterThan(1.5);
    expect(other!.high).toBe(9);
    // Back on a flat map nobody is told how high they are.
    festive.compose(viewOf());
    festive.update(frameOf());
    expect(festive.bubbles(undefined).some((bubble) => 'high' in bubble)).toBe(false);
  });

  it('leaves whatever is drawn flat, and what is said there, where it is', () => {
    const says = () => [{ id: 'a', at, mood: 'pray' as const }];
    const festive = new Festive([part({ bubbles: says }).make]);
    festive.update(frameOf());
    festive.compose({ ...viewOf(), tilt: lean });
    festive.update(frameOf());
    expect(festive.fetched).toBeUndefined();
    expect(festive.bubbles(undefined).some(({ high }) => high)).toBe(false);
  });

  it('gives a click on somebody to the place where they stand', async () => {
    const festive = new Festive([someone().make]);
    const view = { ...viewOf(), tilt: lean };
    festive.update(frameOf());
    festive.compose(view);
    await festive.fetched;
    festive.compose(view);
    // They are seen some characters farther up.
    const [, south] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((row) => place(50.5, row * 2 + 1)).flatMap((to) => {
      taps.length = 0;
      festive.tap({ at: to, ground: 'grass' });
      return taps[0]!.stands ? [taps[0]!.at] : [];
    })[0]!; // prettier-ignore
    expect(south).toBeCloseTo(at[1], 5);
    taps.length = 0;
    // What a roof or a crown hides is not clicked, and beside them is the ground.
    festive.tap({ at: place(20, 5), ground: 'grass' });
    festive.tap({ at: place(50.5, 9), ground: 'building' });
    expect(taps.every(({ stands }) => !stands)).toBe(true);
    // Seen in front of a house, which is where the click was taken to be, it is still for them; behind it, not.
    const row = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((row) => {
      taps.length = 0;
      festive.tap({ at: place(50.5, row * 2 + 1) });
      return taps[0]!.stands;
    })!;
    const onHouse = (high: number, leaves = false) => {
      taps.length = 0;
      const seen = { at: place(50.5, row * 2 + 1), high, leaves };
      festive.tap({ at: place(50, 40), ground: 'building', seen });
      return taps[0]!.stands ?? false;
    };
    expect([onHouse(10), onHouse(40), onHouse(10, true)]).toEqual([true, false, false]);
  });
});
