import type { SchoolYard } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import type { VisibleAgent } from '../life/simulate';
import { assembly } from './assembly';
import { courseAt, LIVE, OPENS, phaseAt, REPLAY } from './assembly/hours';
import { rowsOf, whereIs } from './assembly/rows';
import { drawn, frameOf, place, viewOf } from './stage.test-utils';
import type { FestiveFrame, Festivity } from './types';

const yard: SchoolYard = {
  school: 'school',
  at: [...place(50, 50)],
  size: [40, 30],
  faces: 0,
  pole: [2, -13],
  doors: [[-10, -22], [15, -24]], // prettier-ignore
};
const view = viewOf(200, 60, 0.5, 1);
const project = (lng: number, lat: number) => {
  const [col, row] = view.project(lng, lat);
  return [col, row - 20] as const;
};
const near = { ...view, project };
/** `at` s into the ceremony by the city's clock, or into the round of it. */
const live = (at: number, over: Partial<FestiveFrame> = {}) =>
  frameOf({ time: 1000 + at, ...over, gathering: { yards: [yard], from: 0, since: at - LIVE.raises } }); // prettier-ignore
const heads = ({ count }: ReturnType<typeof drawn>) => count('@');
const show = (at: number, over: Partial<FestiveFrame> = {}, part = assembly()) => drawn(part, live(at, over), near); // prettier-ignore

describe('the course of it', () => {
  it('goes by the clock where one runs, and round and round where it stands still', () => {
    expect(courseAt(0, 99)).toEqual([LIVE, LIVE.raises]);
    expect(courseAt(undefined, 0)).toEqual([REPLAY, OPENS]);
    expect(courseAt(undefined, REPLAY.again!)[1]).toBe(OPENS);
    const phases = [0, 18, 30, 50, 65, 80, 105].map((at) => phaseAt(REPLAY, at));
    expect(phases).toEqual(['gathers', 'hushes', 'raises', 'pledges', 'listens', 'streams', 'over']); // prettier-ignore
    expect(phaseAt(LIVE, -1)).toBe('over');
  });
});

describe('rows', () => {
  const scales = [[0.25, 0.4], [0.5, 1], [1, 1.7], [2, 3.5]] as const; // prettier-ignore
  it.each(scales)('stand apart in whole characters of %s by %s m, in the yard', (wide, tall) => {
    for (const faces of [0, 1, 2, 3] as const) {
      const { pupils, classes } = rowsOf({ wide, tall, stand: undefined }, { ...yard, size: [30, 30], faces }); // prettier-ignore
      expect(classes).toBeGreaterThan(1);
      const taken = new Set(pupils.map(({ at: [x, y] }) => `${(x / wide).toFixed(3)}/${(y / tall).toFixed(3)}`)); // prettier-ignore
      expect(taken.size).toBe(pupils.length);
      for (const { at } of pupils) expect(Math.max(...at.map(Math.abs))).toBeLessThan(17);
      // The same distance from one file to the next in every class.
      const aside = faces & 1 ? 1 : 0;
      const files = [...new Set(pupils.map(({ at }) => Math.round(at[1 - aside]! * 1000)))].sort((a, b) => a - b); // prettier-ignore
      const gaps = files.slice(1).map((x, i) => x - files[i]!);
      expect(new Set(gaps.map((gap) => Math.round(gap / 10))).size).toBeLessThanOrEqual(2);
    }
  });

  it('come from a door to their place and are in it before the hush, and leave it for a door', () => {
    const rows = rowsOf({ wide: 0.5, tall: 1, stand: undefined }, yard);
    for (const course of [LIVE, REPLAY]) {
      const counts = [0, course.hushes * 0.3, course.hushes, course.streams, course.over].map(
        (at) => {
          const there = rows.pupils.map((pupil) => {
            const spot = whereIs(yard, rows, pupil, course, at);
            return spot && { ...spot };
          });
          return [there.filter(Boolean).length, there.filter((spot) => spot?.walks).length];
        },
      );
      const all = rows.pupils.length;
      expect(counts[0]).toEqual([0, 0]);
      expect(counts[1]![0]).toBeGreaterThan(0);
      expect(counts[1]![0]).toBeLessThan(all);
      expect(counts.slice(2, 4)).toEqual([[all, 0], [all, 0]]); // prettier-ignore
      expect(counts[4]).toEqual([0, 0]);
      // Nobody jumps.
      for (const pupil of rows.pupils) {
        let last: readonly [number, number] | undefined;
        for (let at = 0; at < course.over; at += 0.5) {
          const spot = whereIs(yard, rows, pupil, course, at);
          if (spot && last) expect(Math.hypot(spot.x - last[0], spot.y - last[1])).toBeLessThan(6);
          last = spot && [spot.x, spot.y];
        }
      }
    }
  });
});

describe('the flag ceremony', () => {
  it('fills the yard with a school, and empties it again', () => {
    const [before, stands, after] = [5, LIVE.raises + 5, LIVE.over + 5].map((at) =>
      heads(show(at)),
    );
    expect(stands).toBeGreaterThan(60);
    expect(before).toBeLessThan(stands! / 10);
    expect(after).toBe(0);
    expect(show(LIVE.raises + 5, { zoom: 15 }).count('@#')).toBe(0);
  });

  it('is in white, or in what a school is known to wear', () => {
    /** How many characters are far bluer than white is. */
    const blue = (of: SchoolYard) => {
      const { stage } = drawn(assembly(), { ...live(LIVE.raises + 5), gathering: { yards: [of], from: 0, since: 5 } }, near); // prettier-ignore
      let sum = 0;
      for (let i = 0; i < stage.marks.length; i += 4)
        if (stage.marks[i + 3] && stage.marks[i + 2]! - stage.marks[i]! > 40) sum++;
      return sum;
    };
    expect(blue({ ...yard, wears: [0xa9cdf5, 0x46589c] })).toBeGreaterThan(blue(yard) + 100);
  });

  it('has the flag unfold as it goes up, and out all day after', () => {
    const cloth = (at: number) => show(at, { zoom: 19 }).count('=<>');
    expect(cloth(LIVE.raises)).toBeGreaterThan(0);
    expect(cloth(LIVE.pledges)).toBeGreaterThan(cloth(LIVE.raises));
    expect(cloth(LIVE.over + 5)).toBeGreaterThan(0);
  });

  it('has fewer of them in the rain, under umbrellas, and nobody and no flag in a storm', () => {
    const rain = { rain: 0.5, wet: 1, storm: false, cover: 1, gale: 0 };
    const umbrellas = ({ count }: ReturnType<typeof drawn>) => count("'");
    const dry = show(LIVE.raises + 5);
    const part = assembly();
    const wet = show(LIVE.raises + 5, { weather: rain }, part);
    expect(umbrellas(dry)).toBe(0);
    expect(umbrellas(wet)).toBeGreaterThan(20);
    expect(heads(wet)).toBeLessThan(0.8 * heads(dry));
    expect(part.seen!(live(0))).toContain('umbrellas');
    const storm = { ...rain, rain: 1, storm: true, gale: 1 };
    const gone = show(LIVE.raises + 5, { weather: storm });
    expect(gone.count('@#=<>')).toBe(0);
    expect(assembly().sounds!(live(LIVE.raises + 5, { weather: storm }))).toEqual([]);
  });

  it('rings, hushes, and is never heard to sing the anthem', () => {
    const heard = (at: number) => assembly().sounds!(live(at)).map(({ of }) => of);
    expect(heard(1)).toEqual(['assembly-bell', 'assembly-yard']);
    expect(heard(LIVE.hushes + 1)).toEqual([]);
    expect(heard(LIVE.raises + 1)).toEqual(['assembly-flag']);
    expect(heard(LIVE.pledges + 1)).toEqual(['assembly-pledge']);
    expect(heard(LIVE.streams + 1)).toEqual(['assembly-bell', 'assembly-dismissed']);
    // The same ring for as long as it is told of.
    const part = assembly();
    const ids = [900, 901, 903].map((at) => part.sounds!(live(at)).find(({ of }) => of === 'assembly-bell')!.id); // prettier-ignore
    expect(new Set(ids).size).toBe(1);
  });

  it('answers clicks on the flag and on the rows, and takes over whoever strolls there', () => {
    const part: Festivity = assembly();
    const frame = live(LIVE.raises + 5);
    drawn(part, frame, near);
    const at = (x: number, y: number) => place(50 + x, 50 + y);
    expect(part.tap!({ at: at(2, -13) }, frame)).toBe('assembly-flag');
    expect(part.bubbles!(frame)).toMatchObject([{ mood: 'moved' }]);
    // Nobody waves while it goes up.
    expect(part.tap!({ at: at(0, 5), ground: 'building' }, frame)).toBe('assembly-giggle');
    expect(part.bubbles!(frame).map((b) => 'mood' in b && b.mood)).toEqual(['laugh', 'hush']);
    expect(part.tap!({ at: at(0, 5) }, live(LIVE.listens + 5))).toBe('assembly-wave');
    expect(part.tap!({ at: at(40, 5) }, frame)).toBeUndefined();
    const agent = (x: number) => {
      const [lng, lat] = at(x, 0);
      return { kind: 'person', lng, lat } as VisibleAgent;
    };
    expect([0, 40].map((x) => part.draws!(agent(x), frame))).toEqual([true, false]);
    expect(part.draws!(agent(0), live(LIVE.over + 1))).toBe(false);
    const pole = { kind: 'flagpole' } as StreetFixture;
    expect([pole, { ...pole, school: 'school' } as StreetFixture].map((one) => part.hangs!(one))).toEqual([false, true]); // prettier-ignore
  });
});
