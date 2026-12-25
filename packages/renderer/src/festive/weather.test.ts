import { RAIN_KINDS } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { RAINS } from '../life/showers';
import { frameOf } from './stage.test-utils';
import {
  canopyAt,
  canopyRoom,
  coverAt,
  DRY,
  rainSounds,
  tipOf,
  umbrellasOf,
  weathered,
} from './weather';

const storm = { rain: 1, wet: 1, storm: true, cover: 1, gale: 1 };
const rain = { ...storm, storm: false, gale: 0 };

describe('the weather at events', () => {
  it('has people take cover one by one, and come out again more slowly', () => {
    expect(coverAt(undefined, rain, NaN)).toEqual({ cover: 1, gale: 0 });
    const begins = coverAt(DRY, rain, 3);
    expect(begins.cover).toBeGreaterThan(0.1);
    expect(begins.cover).toBeLessThan(1);
    expect(coverAt(rain, DRY, 3).cover).toBeGreaterThan(1 - begins.cover);
    // A drizzle is not worth an umbrella, and any other rain is.
    for (const kind of RAIN_KINDS)
      for (const falls of RAINS[kind].rain)
        expect(coverAt(DRY, { rain: falls, storm: false }, 60).cover).toBe(kind === 'drizzle' ? 0 : 1); // prettier-ignore
  });

  it('opens whole umbrellas over a crowd, more of them as more take cover, and fewer in a storm', () => {
    const count = (share: number, size = 2) => {
      let of = 0;
      for (let r = 0; r < 60; r++) for (let c = 0; c < 120; c++) of += Number(!!canopyAt(size, c, r, share)); // prettier-ignore
      return of;
    };
    expect(count(0)).toBe(0);
    expect(count(0.3)).toBeLessThan(count(0.7));
    // But for the gaps between them.
    expect(count(1)).toBe((60 * 120 * 5) / 6);
    expect(umbrellasOf(0.7, storm)).toBeLessThan(umbrellasOf(0.7, rain));
    expect(umbrellasOf(0.7, DRY)).toBe(0);
  });

  it('has one tip to a room, with all of its umbrella round it', () => {
    for (const size of [0, 1, 2, 3]) {
      const [wide, tall] = canopyRoom(size);
      const tips: [number, number][] = [];
      for (let r = 0; r < tall * 10; r++) for (let c = 0; c < wide * 10; c++) if (tipOf(size, c, r).join() === `${c},${r}`) tips.push([c, r]); // prettier-ignore
      expect(tips).toHaveLength(100);
      for (const [c, r] of tips) {
        const open = !!canopyAt(size, c, r, 0.5);
        for (const by of [-1, 1]) expect(!!canopyAt(size, c + by, r, 0.5)).toBe(open);
        for (const by of tall > 1 ? [-1, 1] : [])
          expect(!!canopyAt(size, c, r + by, 0.5)).toBe(open);
      }
    }
  });

  it('is heard only on what is on the screen', () => {
    const frame = frameOf({ weather: rain });
    expect(rainSounds(frame, []).length).toBe(0);
    expect(rainSounds(frame, ['umbrellas']).map(({ of }) => of)).toEqual(['umbrella-rain']);
    expect(rainSounds(frame, ['undas-tents']).map(({ of }) => of)).toContain('tarp-rain');
    expect(rainSounds(frameOf(), ['umbrellas', 'tents'])).toEqual([]);
  });

  it('has canvas snap in the gusts of a storm, not on a windy day', () => {
    const wind = { from: 270, dir: [1, 0] as const, strength: 0.9 };
    const snaps = (weather: typeof DRY) =>
      [0, 1, 2, 3, 4, 5, 6].flatMap((time) => rainSounds(frameOf({ weather, wind, time }), ['undas-tents'])).filter(({ of }) => of === 'tarp-flap').length; // prettier-ignore
    expect([snaps(DRY), snaps(rain)]).toEqual([0, 0]);
    expect(snaps(storm)).toBeGreaterThan(0);
  });

  it('makes some of those who speak up speak of the rain, and nobody who was clicked', () => {
    const own = Array.from({ length: 40 }, (_, i) => ({ id: `a-${i}`, at: [0, 0] as const, topic: 'fiesta' as const, turn: i, own: true })); // prettier-ignore
    const told = weathered(own, rain);
    const changed = told.filter((bubble, i) => bubble !== own[i]);
    expect(changed.length).toBeGreaterThan(8);
    expect(changed.length).toBeLessThan(32);
    expect(weathered(own, DRY)).toEqual(own);
    const asked = own.map(({ own: _, ...bubble }) => bubble);
    expect(weathered(asked, storm)).toEqual(asked);
  });
});
