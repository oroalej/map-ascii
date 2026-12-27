import { localMetricProjection } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FireReceipt } from '../life/fire-call';
import { AllFires, FIRE_PLACES } from './all';
import type { House, LngLat } from './blaze';
import { onHouse } from './clicked';
import { FIRES, type FireScene } from './fires';
import { SPREADS } from './spread';

const { from } = localMetricProjection([123, 13]);
/** Houses of 10 m by 8 m, 14 m apart along a street of a kilometer. */
const ROW: House[] = Array.from({ length: 80 }, (_, i) => ({
  id: `osm:way/${i}`,
  at: from([14 * i, 0]),
  ring: [[-5, -4], [5, -4], [5, 4], [-5, 4]], // prettier-ignore
  ...{ area: 80, high: 4 },
}));
const at = (i: number) => ROW[i]!.at;
const [west, south] = from([-100, -100]);
const [east, north] = from([1200, 100]);

let fires: AllFires;
let time = 0;
const stir = vi.fn();
beforeEach(() => {
  time = 1000;
  stir.mockClear();
  fires = new AllFires({
    ...{ seed: 3, houses: () => ROW, stir, broke: vi.fn() },
    under: (place, reach) => {
      const house = ROW.find((one) => onHouse(one, place, reach));
      return house && { house, seat: [0, 0] };
    },
  });
});
const light = (place: LngLat, reach = 1) => fires.light(place, reach, { time });
const run = (
  seconds: number,
  receipts: () => readonly FireReceipt[] = () => [],
  wind?: FireScene['wind'],
) => {
  for (const end = time + seconds; time < end;) {
    time += 0.25;
    fires.step({
      ...{ time, camera: { lng: 123, lat: 13, zoom: 18 }, bounds: [west, south, east, north] },
      ...{ lively: true, open: true, quiet: true, rain: 0, wind, receipts: receipts() },
    });
  }
};
/** So much water on each of them. */
const soaked = () =>
  fires.calls.map(({ id }): FireReceipt => ({ id, state: 'there', water: [1, 1, 1] }));

describe('the fires that clicks set', () => {
  it('burn where they are clicked, each with a call and a light of its own', () => {
    expect([light(at(0)), light(at(20)), light(at(40))]).toEqual(['caught', 'caught', 'caught']);
    expect([fires.burning, fires.any]).toEqual([true, true]);
    run(12);
    const { calls, lights } = fires;
    expect(calls.map((call) => call.at)).toEqual([at(0), at(20), at(40)]);
    expect(new Set(calls.map(({ id }) => id)).size).toBe(3);
    expect(lights.map((one) => one.at)).toEqual([at(0), at(20), at(40)]);
  });

  it('do nothing where nothing can burn, and to a house that burns', () => {
    expect(light(from([0, 60]))).toBe('none');
    expect([fires.burning, fires.any]).toEqual([false, false]);
    light(at(3));
    expect(light(at(3))).toBe('burns');
  });

  it('are one fire with a crew of its own where the next house is clicked, up to so many', () => {
    light(at(10));
    expect([light(at(11)), light(at(9))]).toEqual(['caught', 'caught']);
    run(FIRES.noticed + 1);
    expect(fires.calls).toHaveLength(1);
    expect(fires.calls[0]!.more).toHaveLength(SPREADS.most - 1);
    // One more next to them is another fire.
    expect(light(at(12))).toBe('caught');
    run(FIRES.noticed + 1);
    expect(fires.calls).toHaveLength(2);
  });

  it('are never more than so many at a time, until one is out', () => {
    for (let i = 0; i < FIRE_PLACES; i++) expect(light(at(i * 15))).toBe('caught');
    expect(light(at(70))).toBe('full');
    run(20);
    const first = () => soaked().slice(0, 1);
    run(60, first);
    expect(fires.lights).toHaveLength(FIRE_PLACES - 1);
    // The black roof that is left makes room for it.
    expect(light(at(70))).toBe('caught');
    run(FIRES.noticed + 1);
    expect(fires.calls.some((call) => call.at === at(70))).toBe(true);
  });

  it('never have one house burn in two places', () => {
    const wind = { dir: [1, 0] as const, strength: 1 };
    // The first one reaches for the house that the second has, and gets no farther.
    expect([light(at(0)), light(at(2))]).toEqual(['caught', 'caught']);
    run(110, () => [], wind);
    const burns = fires.calls.map((call) => [call.at, ...(call.more ?? []).map((one) => one.at)]);
    expect(burns).toEqual([[at(0), at(1)], [at(2), at(3), at(4)]]); // prettier-ignore
    fires.clear();
    // A click just beside one of three that burn is for that one.
    for (const i of [10, 11, 9]) light(at(i));
    expect(light(from([14 * 10 + 5.8, 0]), 1.2)).toBe('burns');
  });

  it('may be set again in a house that has burnt down, in the place of its black roof', () => {
    light(at(0));
    run(20);
    run(60, soaked);
    expect([fires.burning, fires.any]).toEqual([false, true]);
    expect(light(at(0))).toBe('caught');
    run(12);
    expect(fires.calls).toHaveLength(1);
    expect(fires.lights).toHaveLength(1);
  });

  it('go out by the water of their own trucks', () => {
    light(at(0));
    light(at(30));
    run(20);
    run(60, () => soaked().slice(1));
    expect(fires.lights.map((one) => one.at)).toEqual([at(0)]);
  });

  it('have their own signs over them', () => {
    light(at(0));
    light(at(30));
    run(30);
    const keys = stir.mock.calls.map(([{ key }]) => key as string);
    expect(new Set(keys)).toEqual(new Set(['fire/0', 'fire/1']));
  });

  it('keep another from beginning by itself, and are all gone at once in another year', () => {
    light(at(0));
    light(at(30));
    run(300);
    expect(fires.calls.every(({ id }) => id > 0)).toBe(true);
    fires.clear();
    expect([fires.any, fires.calls, fires.lights, fires.sounding]).toEqual([false, [], [], []]);
  });
});
