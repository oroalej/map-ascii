import { describe, expect, it, vi } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { river } from './river';
import { STROKE } from './river/boats';
import { Course } from './river/course';
import { fleetOf } from './river/fleet';
import { drawn, eventOf, frameOf, place, viewOf } from './stage.test-utils';
import type { FestiveFrame } from './types';

/** The river runs east through the middle of the view, 40 m wide. */
const event = eventOf('fluvial', 0.5, {
  ...{ route: [place(0, 50), place(100, 50)], banks: [[20, 20], [20, 20]] }, // prettier-ignore
  ...{ length_m: 100, width_m: 20, departure_m: 0, landing_m: 100 },
});
const boat = (vehicle: string, east: number, south: number, over: object = {}) => {
  const [[lng, lat], ahead] = [place(east, south), place(east + 1, south)];
  return {
    kind: 'boat',
    event: true,
    vehicle,
    lng,
    lat,
    ahead,
    ...over,
  } as unknown as VisibleAgent;
};
const barge = boat('pagoda', 50, 50);
const towing = boat('voyador', 75, 50);
const banca = boat('baroto', 20, 60);
const aboard = { event: true, kind: 'person', aboard: true } as unknown as VisibleAgent;
const fisher = { ...banca, event: undefined } as unknown as VisibleAgent;
const fleet = [barge, towing, banca];
const flowing = (over: Partial<FestiveFrame> = {}) =>
  frameOf({ event, agents: fleet, minutes: 17.8 * 60, night: 0.7, ...over });
const click = { at: place(35, 40), ground: 'water' } as const;
const clickOn = (agent: VisibleAgent) => ({ at: [agent.lng, agent.lat] as const, agent, ground: 'water' }) as const; // prettier-ignore
const around = (lines: readonly string[], east: number, south: number, reach: number) =>
  lines
    .slice(Math.floor((south - reach) / 2), Math.ceil((south + reach) / 2))
    .map((line) => line.slice(east - reach, east + reach))
    .join('\n');

describe('what is on the river', () => {
  it('is there with its procession only, and not from far up', () => {
    const part = river();
    expect(part.on(frameOf())).toBe(false);
    expect(part.on(frameOf({ event: eventOf('parade') }))).toBe(false);
    expect(part.on(flowing())).toBe(true);
    expect(part.on(flowing({ zoom: 14 }))).toBe(false);
  });

  it('draws the boats and crews of the procession itself, but nobody else', () => {
    const part = river();
    expect(
      [barge, towing, banca, aboard].map((agent) => part.draws!(agent, {} as FestiveFrame)),
    ).toEqual(Array(4).fill(true));
    const watching = { event: true, kind: 'person' } as unknown as VisibleAgent;
    expect([fisher, watching].map((agent) => part.draws!(agent, {} as FestiveFrame))).toEqual([
      false,
      false,
    ]);
  });

  it('has the barge in its middle: both images on tiers, full of men', () => {
    const { lines } = drawn(river(), flowing());
    expect(lines[25]).toMatch(/\(O\).*\[O\]/);
    expect(around(lines, 50, 50, 8).match(/[@0]/g)!.length).toBeGreaterThan(25);
    expect(around(lines, 50, 50, 8).match(/#/g)!.length).toBeGreaterThan(12);
    // One of so few characters is a light still.
    const far = drawn(river(), flowing({ zoom: 16 }), viewOf(40, 20, 6, 10)).lines;
    expect(far[5]!.slice(4, 13)).toMatch(/###/);
  });

  it('has more files of paddlers on either side, as far as there is water', () => {
    const beside = (banks: number) => {
      const narrow = { ...event, route: { ...event.route, banks: [[banks, banks], [banks, banks]] } } as typeof event; // prettier-ignore
      const { lines } = drawn(river(), flowing({ agents: [towing], event: narrow }));
      return around(lines, 72, 42, 3).match(/[@0]/g)?.length ?? 0;
    };
    expect(beside(20)).toBeGreaterThan(5);
    expect(beside(5)).toBe(0);
  });

  it('is lit from the banks and the boats, as the day goes', () => {
    const lit = (over: Partial<FestiveFrame>) =>
      drawn(river(), flowing({ agents: [], ...over })).count('*+');
    const [noon, dusk] = [lit({ minutes: 13 * 60, night: 0 }), lit({})];
    // Nobody's candle floats: the middle of the river stays dark.
    expect(around(drawn(river(), flowing({ agents: [] })).lines, 50, 50, 10)).not.toContain('*');
    expect(noon).toBeGreaterThan(0);
    expect(dusk).toBeGreaterThan(2 * noon);
  });

  it('has each boat stay what it is, whichever way the barge heads', () => {
    const small = [20, 45, 80].map((east) => boat('baroto', east, 60));
    const names = (ahead: readonly [number, number]) =>
      fleetOf({ agents: [{ ...barge, ahead } as unknown as VisibleAgent, ...small] }).hulls.map(({ name }) => name); // prettier-ignore
    expect(names(place(51, 50))).toEqual(names(place(49, 50)));
    expect(new Set(names(place(51, 50))).size).toBe(4);
  });

  it('works out its fleet once a picture, and not for each who asks of it', () => {
    const part = river();
    const find = vi.spyOn(Course.prototype, 'find');
    const at = (time: number) => flowing({ time, agents: [...fleet] });
    drawn(part, at(10));
    find.mockClear();
    for (const time of [10, 10.02, 10.05]) {
      part.bubbles!(at(time));
      part.sounds!(at(time));
      part.seen!(at(time));
    }
    expect(find).not.toHaveBeenCalled();
    part.bubbles!(at(11));
    expect(find).toHaveBeenCalled();
    find.mockRestore();
  });

  it('dips all paddles at once', () => {
    const splashes = (time: number) =>
      around(drawn(river(), flowing({ agents: [towing], time })).lines, 75, 50, 7).match(/'/g)?.length ?? 0; // prettier-ignore
    const [pulls, rests] = [splashes(STROKE * 10.1), splashes(STROKE * 10.7)];
    expect(pulls).toBeGreaterThan(rests + 5);
  });
});

describe('a click', () => {
  it('sets a candle on the water, which drifts off and burns for minutes', () => {
    const part = river();
    expect(part.tap!(click, frameOf())).toBeUndefined();
    expect(part.tap!({ ...click, ground: 'grass' }, flowing())).toBeUndefined();
    expect(part.tap!({ ...click, crowd: true }, flowing())).toBeUndefined();
    expect(part.tap!(click, flowing())).toBe('river-candle');
    const light = (time: number, east: number) => {
      const { stage } = drawn(part, flowing({ agents: [], time }));
      return stage.light[(20 * stage.cols + east) * 4]!;
    };
    const none = (time: number, east: number) =>
      drawn(river(), flowing({ agents: [], time })).stage.light[(20 * 100 + east) * 4]!;
    expect(light(5, 34)).toBeGreaterThan(none(5, 34) + 60);
    // The river takes it down with it, and that is against the way the procession goes.
    expect(light(60, 14)).toBeGreaterThan(none(60, 14) + 60);
    expect(light(500, 14)).toBe(none(500, 14));
  });

  it('greets the barge: light runs out over the water, and the doves go up', () => {
    const part = river();
    expect(part.tap!(clickOn(barge), flowing())).toBe('river-barge');
    const calm = drawn(river(), flowing({ time: 1.5 }));
    const glad = drawn(part, flowing({ time: 1.5 }));
    const aloft = ({ stage }: typeof calm) => stage.rules.filter((rule) => rule & 8).length;
    expect(aloft(calm)).toBe(0);
    expect(aloft(glad)).toBeGreaterThan(3);
    expect(glad.lines).not.toEqual(calm.lines);
    expect(drawn(part, flowing({ time: 60 })).stage.rules.some((rule) => rule & 8)).toBe(false);
  });

  it('has the boat it is on raise its paddles, and no other', () => {
    const part = river();
    expect(part.tap!(clickOn(towing), flowing())).toBe('river-boat');
    expect(part.tap!(clickOn(fisher), flowing())).toBeUndefined();
    const near = (of: ReturnType<typeof river>, east: number) =>
      around(drawn(of, flowing({ time: 0.1 })).lines, east, 50, 7);
    expect(near(part, 75)).not.toEqual(near(river(), 75));
    expect(near(part, 50)).toEqual(near(river(), 50));
  });
});

it('is heard close to its boats, and the bell as it comes to its church', () => {
  const part = river();
  const of = (progress: number, time = 0) =>
    part.sounds!(flowing({ time, event: { ...event, progress } })).map(({ of }) => of);
  expect(part.sounds!(frameOf())).toEqual([]);
  expect(of(0.5)).toEqual(['river-hulls']);
  expect(of(0.95, 10)).toContain('river-bell');
  // It rings for a while, and then again.
  expect(of(0.95, 50)).not.toContain('river-bell');
  expect(of(0.95, 50)).toContain('river-burst');
  expect(of(0.95, 98)).toContain('river-bell');
});

it('answers a click with a word or a mood, and says something by itself now and then', () => {
  const part = river();
  const says = (time: number) =>
    part.bubbles!(flowing({ time })).map((bubble) => ('mood' in bubble ? bubble.mood : bubble.topic)); // prettier-ignore
  expect(part.bubbles!(frameOf())).toEqual([]);
  part.tap!(click, flowing({ time: 100 }));
  expect(says(101)).toEqual(['river-candle']);
  part.tap!(clickOn(towing), flowing({ time: 200 }));
  expect(says(201)).toEqual(['paddlers']);
  part.tap!(clickOn(barge), flowing({ time: 300 }));
  expect(says(300.5)).toEqual(['fluvial']);
  // Those who tow it answer, and whoever is in the small boat next to it.
  expect(says(301.5)).toEqual(['fluvial', 'paddlers', 'moved']);
  const alone = Array.from({ length: 60 }, (_, i) => says(400 + i));
  expect(Math.max(...alone.map((said) => said.length))).toBe(1);
  expect(alone.filter((said) => !said.length).length).toBeGreaterThan(20);
});

it('is in the legend as long as it is in view, and forgets it all once it is over', () => {
  const part = river();
  expect(part.seen!(flowing())).toEqual(['river-barge', 'river-boats', 'river-candles', 'river-kerchiefs']); // prettier-ignore
  expect(part.seen!(flowing({ agents: [banca] }))).not.toContain('river-barge');
  const [east, south] = place(300, 300);
  const elsewhere = { bounds: [place(200, 0)[0], south, east, place(0, 200)[1]] } as const;
  expect(part.seen!(flowing(elsewhere))).toEqual([]);
  part.tap!(click, flowing());
  expect(part.seen!(flowing())).toContain('river-own');
  // It drifts: out of one view into the next, until it has burnt down.
  const half = (from: number, time: number) =>
    part.seen!(flowing({ time, bounds: [place(from, 0)[0], place(0, 100)[1], place(from + 25, 0)[0], 0] })).includes('river-own'); // prettier-ignore
  expect([half(25, 0), half(0, 0)]).toEqual([true, false]);
  expect([half(25, 60), half(0, 60)]).toEqual([false, true]);
  expect(part.seen!(flowing({ time: 500 }))).not.toContain('river-own');
  part.tap!(clickOn(barge), flowing());
  part.clear!();
  expect(drawn(part, flowing({ time: 2 })).lines).toEqual(
    drawn(river(), flowing({ time: 2 })).lines,
  );
});
