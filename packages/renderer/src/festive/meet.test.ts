import type { RuntimeVenue } from '@atlas/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { meet } from './meet';
import { READY } from './meet/races';
import { drawn, frameOf, place, viewOf } from './stage.test-utils';
import type { FestiveFrame, Festivity } from './types';

const venue: RuntimeVenue = {
  id: 'oval',
  track: { center: [...place(160, 100)], bearing: 0, length_m: 173, width_m: 86.4, lanes: 8, lane_m: 1.22 }, // prettier-ignore
  stand: { center: [...place(63, 100)], length_m: 118, depth_m: 17, height_m: 6 },
  field: { center: [...place(160, 100)], length_m: 97, width_m: 49.4 },
  meets: { starts: [], days: 3, hours: [450, 1050] },
};
const view = viewOf(300, 130, 0.75, 1.6);
const [east, south] = place(225, 208);
const at = (time: number, over: Partial<FestiveFrame> = {}) =>
  frameOf({ time, bounds: [0, south, east, 0], ...over, gathering: { yards: [], venue } });
const rain = { rain: 0.5, wet: 1, storm: false, cover: 1, gale: 0 };
let part: Festivity;
/** When the first whistle goes, s after it is first looked at. */
const WHISTLE = 3.5;
beforeEach(() => {
  part = meet();
  part.on(at(0));
});
const columns = (lines: readonly string[], from: number, to: number) => lines.map((line) => line.slice(from / 0.75, to / 0.75)).join('\n'); // prettier-ignore
const heads = (text: string) => [...text].filter((c) => c === '@').length;

describe('a sports meet', () => {
  it('packs the stand, has a team of every color on the field, and runners on the track', () => {
    const { lines, stage } = drawn(part, at(WHISTLE + 5), view);
    const stand = columns(lines, 55, 72);
    expect([...stand].filter((c) => '@o'.includes(c)).length).toBeGreaterThan(200);
    const field = columns(lines, 128, 150);
    expect(heads(field)).toBeGreaterThan(8 * 5);
    expect(heads(columns(lines, 116.5, 127))).toBeGreaterThanOrEqual(3);
    expect(part.seen!(at(0))).toEqual(expect.arrayContaining(['meet-crowd', 'meet-teams', 'meet-runners', 'tents'])); // prettier-ignore
    expect(stage.marks.some((v) => v > 0)).toBe(true);
  });

  it('is only a crowd from far away, and nothing on a day without one', () => {
    const far = drawn(part, at(5), viewOf(60, 30, 5.5, 8));
    expect(far.count('oY')).toBeGreaterThan(10);
    expect(part.seen!(at(5))).toEqual(['meet-crowd']);
    expect(part.on(frameOf())).toBe(false);
  });

  it('goes on under umbrellas, but not in a downpour, and is over in a storm', () => {
    const wet = drawn(part, at(WHISTLE + 5, { weather: rain }), view);
    expect(wet.count('*')).toBeGreaterThan(60);
    expect(part.seen!(at(5))).toEqual(expect.arrayContaining(['meet-runners', 'umbrellas']));
    drawn(part, at(WHISTLE + 5, { weather: { ...rain, rain: 0.9 } }), view);
    expect(part.seen!(at(5))).not.toContain('meet-runners');
    const storm = { ...rain, rain: 1, storm: true, gale: 1 };
    expect(drawn(part, at(WHISTLE + 5, { weather: storm }), view).count('@')).toBe(0);
    expect(part.sounds!(at(5, { weather: storm }))).toEqual([]);
  });

  it('whistles once for each race, and cheers whoever wins', () => {
    const ids = { 'meet-whistle': new Set<number>(), 'meet-cheer': new Set<number>() };
    for (let time = 0; time < 200; time += 0.5) {
      const heard = part.sounds!(at(time));
      expect(heard[0]).toMatchObject({ of: 'meet-crowd' });
      for (const { of, id, age } of heard)
        if (of in ids) {
          expect(age).toBeLessThan(4);
          ids[of as keyof typeof ids].add(id!);
        }
    }
    expect([...ids['meet-whistle']]).toEqual([0, 1, 2, 3]);
    expect([...ids['meet-cheer']]).toEqual([0, 1, 2]);
  });

  it('answers a click on the stand, on a team and on the track, and none beside them', () => {
    const now = at(1);
    drawn(part, now, view);
    const tap = (x: number, y: number) => part.tap!({ at: place(x, y) }, now);
    expect(tap(63, 90)).toBe('meet-wave');
    expect(part.bubbles!(now)).toMatchObject([{ mood: 'party' }]);
    expect(tap(134, 105)).toBe('meet-team');
    expect(tap(122, 160)).toBe('meet-cheer');
    expect(part.bubbles!(now)).toMatchObject([{ mood: 'cheers' }, { topic: 'meet' }]);
    expect(tap(95, 20)).toBeUndefined();
    // Their arms go up all along it, and no more than usual where nobody has clicked.
    tap(63, 100);
    const arms = (of: Festivity) => [...columns(drawn(of, at(1.6), view).lines, 55, 72)].filter((c) => c === '\\').length; // prettier-ignore
    const calm = meet();
    calm.on(at(0));
    expect(arms(part)).toBeGreaterThan(arms(calm) + 10);
  });

  it('says so when a race starts and when it is won, and lets few speak otherwise', () => {
    const topics = new Set<string>();
    for (let time = 0; time < 120; time += 0.5) {
      const said = part.bubbles!(at(time));
      expect(said.length).toBeLessThanOrEqual(1);
      for (const bubble of said) topics.add('topic' in bubble ? bubble.topic : bubble.mood);
    }
    expect([...topics]).toEqual(expect.arrayContaining(['meet-start', 'meet-finish', 'meet']));
    expect(READY).toBeGreaterThan(WHISTLE);
  });

  it('takes over whoever strolls on the oval or sits in the stand', () => {
    const agent = (x: number, over = {}) => {
      const [lng, lat] = place(x, 100);
      return { kind: 'person', lng, lat, ...over } as VisibleAgent;
    };
    expect([63, 95, 160].map((x) => part.draws!(agent(x), at(1)))).toEqual([true, false, true]);
    expect(part.draws!(agent(160, { kind: 'dog' }), at(1))).toBe(false);
  });
});
