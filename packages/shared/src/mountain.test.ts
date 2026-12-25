import { describe, expect, it } from 'vitest';
import { cloudMood, cloudPours, slopeClouds, type MountainConfig } from './mountain';

/** Clear at six, in cloud at three; July is the cloudiest month, and its top keeps a cap. */
const mountain: MountainConfig = {
  name: { en: 'Fixture Mountain' },
  view: { lat: 3, lng: 2, zoom: 15 },
  foot: 100,
  clouds: {
    hours: [
      [0, 0.3, 1400],
      [6, 0.1, 1600],
      [10, 0.5, 1200],
      [15, 0.9, 700],
      [21, 0.3, 1300],
    ],
    months: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 0.5, 0.5],
    cap: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.4, 0.2, 0.2, 0.2, 0.2, 0.2],
  },
  source: 'Fixture',
};
const JANUARY = 1,
  JULY = 7;
const at = (month: number, hour: number) => ({ month, minutes: hour * 60 });

describe('slopeClouds', () => {
  it('follows the hours of the pack, straight between them', () => {
    expect(slopeClouds(mountain, at(JULY, 15))).toEqual({ share: 0.9, base: 700 });
    const { share, base } = slopeClouds(mountain, at(JULY, 12.5));
    expect(share).toBeCloseTo(0.7);
    expect(base).toBeCloseTo(950);
  });
  it('goes on over midnight', () => {
    const { share, base } = slopeClouds(mountain, at(JULY, 22.5));
    expect(share).toBeCloseTo(0.4);
    expect(base).toBeCloseTo(1350);
    expect(slopeClouds(mountain, at(JULY, 24)).base).toBeCloseTo(1400);
  });
  it('has fewer clouds in a clearer month, as low as in the others', () => {
    expect(slopeClouds(mountain, at(JANUARY, 15))).toEqual({ share: 0.45, base: 700 });
  });
  it('leaves the cap of the month on the top at the clearest hour', () => {
    expect(slopeClouds(mountain, at(JULY, 6)).share).toBeCloseTo(0.4);
    expect(slopeClouds(mountain, at(JANUARY, 6)).share).toBeCloseTo(0.1);
  });
});

describe('cloudMood', () => {
  it('tells the day of a mountain: few, gathering, covered, thinning', () => {
    const mood = (hour: number) => cloudMood(mountain, at(JULY, hour));
    expect([6, 9.5, 15, 19.5].map(mood)).toEqual(['few', 'gathering', 'covered', 'thinning']);
  });
  it('calls the cap alone few, however much it is', () => {
    expect(cloudMood(mountain, at(JULY, 3))).toBe('few');
  });
  it('compares across midnight', () => {
    const late: MountainConfig = {
      ...mountain,
      clouds: {
        ...mountain.clouds,
        hours: [
          [2, 0.5, 1000],
          [12, 0.1, 1500],
          [22, 0.4, 1100],
        ],
        cap: Array<number>(12).fill(0),
      },
    };
    expect(cloudMood(late, at(JULY, 0))).toBe('gathering');
    expect(cloudMood(late, at(JULY, 23.9))).toBe('gathering');
    expect(cloudMood(late, at(JULY, 4))).toBe('thinning');
  });
  it('never covers the mountain in a clear month', () => {
    const moods = Array.from({ length: 24 }, (_, hour) => cloudMood(mountain, at(JANUARY, hour)));
    expect(moods).not.toContain('covered');
    expect(moods).toContain('gathering');
  });
});

describe('cloudPours', () => {
  const pours = {
    over: 1000,
    hours: [[0, 0.5], [6, 1], [12, 0], [18, 0]] as [number, number][],
    months: [1, ...Array<number>(11).fill(0)],
    source: 'Fixture',
  }; // prettier-ignore
  it('goes by the hour and the month, and is nothing for a mountain without it', () => {
    const share = (hour: number, month = 1) => cloudPours({ ...mountain, pours }, at(month, hour));
    expect([0, 3, 6, 9, 15, 21].map((hour) => share(hour))).toEqual([0.5, 0.75, 1, 0.5, 0, 0.25]);
    expect(share(6, 7)).toBe(0);
    expect(cloudPours(mountain, at(1, 6))).toBe(0);
  });
});
