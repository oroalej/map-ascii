import type { MountainFall } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { FALLS, FallsTalk, fallClicked, fallHeard, fallNear, fallsNow, fallsState } from './falls';

const fall: MountainFall = {
  name: { en: 'Fixture Falls' },
  lip: [123.1, 13.6001],
  pool: [123.1, 13.6],
  out: [123.0999, 13.5999],
  half: [6, 5],
  view: { lat: 13.6, lng: 123.1, zoom: 20 },
  source: 'Fixture',
};
const flow = (river: number, seconds = 0, from?: number) =>
  fallsNow(river, from === undefined ? [] : [{ from, until: from + 60 }], seconds).flow;

describe('how much water comes down the falls', () => {
  it('goes by the month: a trickle while the rivers are low, never dry', () => {
    expect(flow(-1)).toBe(FALLS.least);
    expect(fallsState(flow(-1))).toBe('trickling');
    expect(fallsState(flow(0.6))).toBe('splashing');
    expect(flow(1)).toBeCloseTo(FALLS.most);
    // The rain in the city's river doesn't come from here.
    expect(flow(2)).toBeCloseTo(FALLS.most);
  });

  it('roars soon after rain on the slopes, in any month, and calms down once that stops', () => {
    for (const river of [-1, 1]) {
      const before = flow(river);
      expect(flow(river, 100 + FALLS.comes[0], 100)).toBeCloseTo(before);
      expect(fallsState(flow(river, 130, 100))).toBe('roaring');
      expect(flow(river, 160, 100)).toBeCloseTo(1);
      expect(flow(river, 200, 100)).toBeLessThan(1);
      expect(flow(river, 161 + FALLS.goes, 100)).toBeCloseTo(before);
    }
  });

  it('turns brown with it', () => {
    expect(fallsNow(0, [], 50).mud).toBe(0);
    expect(fallsNow(0, [{ from: 0, until: 60 }], 60).mud).toBeGreaterThan(0.5);
  });
});

describe('who is near one', () => {
  const box = (half: number, east = 0): [number, number, number, number] => [
    123.1 + east - half,
    13.6 - half,
    123.1 + east + half,
    13.6 + half,
  ];
  const camera = (zoom: number) => ({ lat: 13.6, lng: 123.1, zoom });

  it('finds it from its pool', () => {
    expect(fallNear([fall], [123.1, 13.6002], 30)?.off).toBeCloseTo(22, 0);
    expect(fallNear([fall], [123.1, 13.6004], 30)).toBeUndefined();
  });

  it('has them say how they do: to a click, on coming near, and when that changes', () => {
    expect(fallClicked([fall], [123.1, 13.60002], 0.1)?.bubble).toMatchObject({
      subject: 'water',
      mood: 'trickling',
    });
    expect(fallClicked([fall], [123.1, 13.6002], 0.1)).toBeUndefined();
    const talk = new FallsTalk();
    const say = (flow: number, zoom = 20, east = 0) =>
      talk.now([fall], flow, box(0.0004, east), camera(zoom))?.bubble?.mood;
    expect(say(0.1, 16)).toBeUndefined();
    expect([say(0.1), say(0.1), say(0.3), say(0.9), say(1)]).toEqual([
      'trickling',
      undefined,
      'splashing',
      'roaring',
      undefined,
    ]);
    expect([say(1, 20, 0.004), say(1)]).toEqual([undefined, 'roaring']);
  });

  it('hears it close up, and not from high above or from the next valley', () => {
    expect(fallHeard([fall], box(0.0004), camera(20))).toBeCloseTo(1);
    const further = fallHeard([fall], box(0.0004, 0.001), camera(20));
    expect(further).toBeGreaterThan(0);
    expect(further).toBeLessThan(0.5);
    expect(fallHeard([fall], box(0.0004, 0.004), camera(20))).toBe(0);
    expect(fallHeard([fall], box(0.1), camera(13))).toBe(0);
    expect(fallHeard([], box(0.0004), camera(20))).toBe(0);
  });
});
