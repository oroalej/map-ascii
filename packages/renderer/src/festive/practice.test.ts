import type { RuntimeVenue } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { outOf, ovalOf } from '../gatherings/oval';
import type { VisibleAgent } from '../life/simulate';
import { practice } from './practice';
import { trainsAt } from './practice/hours';
import { joggersOf, type Jogger } from './practice/joggers';
import { lapFrom, lessonAt, pairAt, runnerAt, type Lesson } from './practice/lesson';
import { drawn, frameOf, place, viewOf } from './stage.test-utils';
import type { FestiveFrame } from './types';

const venue: RuntimeVenue = {
  id: 'oval',
  track: { center: [...place(100, 60)], bearing: 90, length_m: 164, width_m: 88, lanes: 5, lane_m: 1.2, surface: 'dirt' }, // prettier-ignore
  field: { center: [...place(100, 60)], length_m: 75, width_m: 46 },
  practice: { joggers: [300, 420], classes: [450, 690], games: [930, 1080] },
};
const oval = ovalOf(venue.track);
const view = viewOf(300, 100, 0.7, 1.3);
const [east, south] = place(200, 120);
const at = (minutes: number, over: Partial<FestiveFrame> = {}, school = true) =>
  frameOf({ minutes, time: 10, bounds: [0, south, east, 0], ...over, gathering: { yards: [], practice: { venue, school } } }); // prettier-ignore
const rain = (much: number, gale = 0) => ({
  rain: much,
  wet: 1,
  storm: gale > 0,
  cover: much,
  gale,
});
const DAWN = 350,
  LESSON = 500,
  GAME = 990;

describe('what goes on at an oval', () => {
  it('goes by the hour, and has classes on school days only', () => {
    const on = (minutes: number, school = true) => Object.entries(trainsAt(venue.practice, minutes, school)).filter(([, is]) => is).map(([name]) => name); // prettier-ignore
    expect([DAWN, LESSON, 750, GAME].map((m) => on(m))).toEqual([['joggers'], ['classes'], [], ['games']]); // prettier-ignore
    expect(on(LESSON, false)).toEqual([]);
    expect(on(GAME, false)).toEqual(['games']);
  });

  it('shows each of them, and nothing at noon, far off or in a storm', () => {
    const seen = (frame: FestiveFrame) => {
      const part = practice();
      drawn(part, frame, view);
      return part.on(frame) ? part.seen!(frame) : [];
    };
    expect(seen(at(DAWN))).toEqual(['practice-joggers']);
    expect(seen(at(LESSON))).toEqual(['practice-class']);
    expect(seen(at(GAME))).toEqual(['practice-game']);
    for (const off of [
      at(750),
      at(LESSON, {}, false),
      at(DAWN, { zoom: 15 }),
      at(GAME, { weather: rain(1, 1) }),
      at(LESSON, { weather: rain(0.6) }),
      frameOf(),
    ])
      // prettier-ignore
      expect(seen(off)).toEqual([]);
  });

  it('is quiet where nothing is on, and whoever asks gets no answer', () => {
    const part = practice();
    for (const frame of [frameOf(), at(750)]) {
      expect(part.sounds!(frame)).toEqual([]);
      expect(part.bubbles!(frame)).toEqual([]);
      expect(part.tap!({ at: place(100, 60) }, frame)).toBeUndefined();
    }
  });

  it('takes over whoever strolls over the field during a lesson, but not on the track at dawn', () => {
    const part = practice();
    const agent = {
      kind: 'person',
      lng: place(100, 60)[0],
      lat: place(100, 60)[1],
    } as VisibleAgent;
    expect(part.draws!(agent, at(LESSON))).toBe(true);
    expect(part.draws!(agent, at(DAWN))).toBe(false);
    expect(part.draws!({ ...agent, lng: place(195, 60)[0] }, at(LESSON))).toBe(false);
  });

  it('answers clicks on a jogger, a class and a game', () => {
    const part = practice();
    // In its rows, which are on one half of the field; the other class has its court on the other.
    for (const x of [82, 118]) expect(part.tap!({ at: place(x, 60) }, at(LESSON))).toBe('practice-class'); // prettier-ignore
    expect(part.bubbles!(at(LESSON))).toHaveLength(1);
    // Then on the track, and no longer where its rows were.
    const running = at(LESSON, { time: 90 });
    expect(part.tap!({ at: place(118, 60) }, running)).toBeUndefined();
    const hits = Array.from({ length: 80 }, (_, i) => {
      const { x, y } = pairAt(ovalOf(venue.track), lapFrom(ovalOf(venue.track), 0), { gone: 5 * i } as Lesson, 0); // prettier-ignore
      return part.tap!({ at: place(100 - y, 60 + x) }, running);
    }).filter(Boolean);
    expect(hits.length).toBeGreaterThan(2);
    expect(hits.length).toBeLessThan(16);
    const passer = { kind: 'dog', lng: place(82, 60)[0], lat: place(82, 60)[1] } as unknown as VisibleAgent; // prettier-ignore
    expect(part.tap!({ at: place(82, 60), agent: passer }, at(LESSON))).toBeUndefined();
    expect(part.tap!({ at: place(100, 60) }, at(GAME))).toBe('practice-game');
    const jogger = part.sounds!(at(DAWN)).find(({ of }) => of === 'practice-steps')!;
    expect(part.tap!({ at: [jogger.lng, jogger.lat] }, at(DAWN))).toBe('practice-wave');
    expect(part.tap!({ at: place(100, 60) }, at(DAWN))).toBeUndefined();
    expect(part.tap!({ at: place(100, 60), ground: 'crown' }, at(GAME))).toBeUndefined();
  });

  it('whistles for each exercise once, and thuds with each kick', () => {
    const part = practice();
    const ids = new Set<number>();
    for (let time = 0; time < 100; time += 0.5)
      for (const { of, id } of part.sounds!(at(LESSON, { time }))) if (of === 'practice-whistle') ids.add(id!); // prettier-ignore
    expect(ids.size).toBeGreaterThanOrEqual(6);
    expect(ids.size).toBeLessThanOrEqual(12);
    const kicks = new Set<number>();
    for (let time = 0; time < 46; time += 0.5)
      for (const { of, id } of part.sounds!(at(GAME, { time }))) if (of === 'practice-kick') kicks.add(id!); // prettier-ignore
    expect(kicks.size).toBeGreaterThan(12);
    expect(kicks.size).toBeLessThanOrEqual(21);
  });
});

it('has other joggers at another oval and hour, though time stands still', () => {
  const part = practice();
  const steps = (frame: FestiveFrame) => part.sounds!(frame).find(({ of }) => of === 'practice-steps')!; // prettier-ignore
  const other = { ...venue, track: { ...venue.track, center: [...place(400, 60)] as [number, number] } }; // prettier-ignore
  const here = steps(at(DAWN));
  const there = steps({ ...at(DAWN), gathering: { yards: [], practice: { venue: other, school: true } } }); // prettier-ignore
  expect(there.lng).toBeGreaterThan(here.lng + 100 / 111_320);
  expect(steps(at(302))).not.toEqual(here);
});

describe('joggers', () => {
  const all = (time: number, minutes: number, wet = 0) => {
    const out: Jogger[] = [];
    joggersOf(oval, [300, 420], { time, minutes, rain: wet }, (one) => out.push(one));
    return out;
  };
  it('are few at first, many at sunrise, and gone at the end or in a downpour', () => {
    const [first, sunrise, last] = [300, 350, 419].map((minutes) => all(0, minutes).length);
    expect(first).toBeGreaterThan(0);
    expect(sunrise).toBeGreaterThan(3 * first!);
    expect(last).toBeLessThan(sunrise! / 2);
    expect(all(0, 350, 0.4).length).toBeLessThan(sunrise!);
    expect(all(0, 350, 0.9)).toHaveLength(0);
  });
  it('keep to the lanes and to a human pace', () => {
    for (let time = 0; time < 300; time += 1) {
      const [now, next] = [all(time, 350), all(time + 0.1, 350)];
      for (const [i, one] of now.entries()) {
        const out = outOf(oval, one.x, one.y);
        expect(out).toBeGreaterThan(oval.radius - oval.ring - 1);
        expect(out).toBeLessThan(oval.radius + 1);
        const pace = Math.hypot(next[i]!.x - one.x, next[i]!.y - one.y) / 0.1;
        expect(pace).toBeGreaterThan(1);
        expect(pace).toBeLessThan(3.5);
      }
    }
  });
  it('come in from the field and go out to it a step at a time', () => {
    let was = new Map(all(0, 300).map((one) => [one.n, one]));
    for (let s = 1; s < 1800; s++) {
      const now = new Map(all(s, 300 + s / 60).map((one) => [one.n, one]));
      for (const [n, one] of now) {
        const before = was.get(n);
        if (before) expect(Math.hypot(one.x - before.x, one.y - before.y)).toBeLessThan(5);
      }
      was = now;
    }
  });
});

describe('a lesson', () => {
  const lap = lapFrom(oval, -18);
  it('goes from exercises to a lap and back again without a jump', () => {
    let was = lessonAt(lap, 0);
    for (let time = 0.1; time < 500; time += 0.1) {
      const now = lessonAt(lap, time);
      if (now.n === was.n) {
        expect(Math.abs(now.out - was.out)).toBeLessThan(0.05);
        expect(now.gone - was.gone).toBeGreaterThanOrEqual(0);
        expect(now.gone - was.gone).toBeLessThan(0.5);
      } else expect([was.out < 0.05, now.out]).toEqual([true, 0]);
      expect(!!now.drill && now.runs).toBe(false);
      was = now;
    }
  });
  it('jogs over to the track beside its rows no faster than it runs', () => {
    for (const rows of [-18, 0, 60]) {
      const of = lapFrom(oval, rows);
      const { x, y } = pairAt(oval, of, lessonAt(of, 0), 0);
      const pace = Math.hypot(x, y - rows) / of.goes;
      expect(pace).toBeGreaterThan(1.5);
      expect(pace).toBeLessThan(2.7);
      expect(of.goes).toBeLessThan(25);
    }
  });
  it('has runners who stay on the court of patintero and get to both ends of it', () => {
    const ends = [9, -9];
    let was = runnerAt(2, 0);
    for (let time = 0; time < 120; time += 0.1) {
      const now = runnerAt(2, time);
      const { x, along } = now;
      // On a court 7 m wide.
      expect(Math.abs(x - was.x) * 3.5).toBeLessThan(0.9);
      was = now;
      expect(Math.abs(x)).toBeLessThanOrEqual(1);
      ends[0] = Math.min(ends[0]!, along);
      ends[1] = Math.max(ends[1]!, along);
    }
    expect(ends[0]).toBeCloseTo(-0.5, 1);
    expect(ends[1]).toBeCloseTo(3.5, 1);
  });
});
