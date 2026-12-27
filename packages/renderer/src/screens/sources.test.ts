import { describe, expect, it } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import type { VisibleAgent } from '../life/simulate';
import { TRAIN } from '../life/config';
import { DARK, Form, rayTo } from '../life/lamp-shadows';
import { ENDS, reachOf, seenOf, SOURCES } from '../life/light-sources';
import { VEHICLES } from '../life/vehicles';
import { shining, TRAIN_LIGHT, type Shine } from './sources';

/** A degree is a m here, and eight px; the middle of the view is at 0, 0. */
const frame = (over: object = {}) =>
  ({
    agents: [],
    time: 0,
    metersPerPx: 0.125,
    view: { cellDev: { w: 8, h: 8 }, width: 800, height: 400 },
    placement: { toCell: (lng: number, lat: number) => [lng + 50, 25 - lat] },
    ...over,
  }) as unknown as DrawingFrame;
const lightsOf = (over: object) => {
  const list: Shine[] = [];
  shining(frame(over), (light) => list.push(light));
  return list;
};
const car = (over: Partial<VisibleAgent>, lng = 0): VisibleAgent =>
  ({ kind: 'vehicle', lng, lat: 0, flap: 0, ahead: [lng + 1, 0], side: [lng, -1], ...over }); // prettier-ignore
const police = (id: number, lng = 0) =>
  car({ vehicle: 'police', beacon: { half: 0, colors: [0, 1] }, inspectionId: id }, lng);

describe('a train', () => {
  it('throws a beam ahead of its engine, and light out of both sides of a coach', () => {
    const [beam, ...none] = lightsOf({ agents: [car({ kind: 'train', vehicle: 'locomotive' })] });
    expect(none).toEqual([]);
    expect(beam).toMatchObject({ way: [1, 0], ahead: VEHICLES.locomotive.length / 2, widens: TRAIN_LIGHT.beam.widens, source: SOURCES.train }); // prettier-ignore
    const windows = lightsOf({ agents: [car({ kind: 'train', vehicle: 'coach' })] });
    expect(windows).toHaveLength(2);
    expect(windows[0]!.way![1]).toBe(1);
    expect(windows[1]!.way![1]).toBe(-1);
    for (const { windows: apart } of windows) expect(apart).toBe(TRAIN_LIGHT.windows.apart);
  });
  it('lights no place up more than twice a second as it goes by', () => {
    const { half, apart } = TRAIN_LIGHT.windows;
    // As the shader has it, close by, where the rows of windows are told apart best.
    const lit = (side: number) => {
      if (Math.abs(side) > half) return 0;
      const off = Math.abs(((((side / apart) % 1) + 1) % 1) - 0.5) * 2;
      const share = Math.min(1, Math.max(0, (off - 0.7) / 0.28));
      return 1 - share * share * (3 - 2 * share);
    };
    const long = VEHICLES.coach.length + TRAIN.coupling;
    const fastest = 14;
    const ups: number[] = [];
    let was = 0;
    for (let time = 0; time < (5 * long) / fastest; time += 0.005) {
      const at = time * fastest;
      const now = lit((at % long) - long / 2);
      if (now >= 0.5 && was < 0.5) ups.push(time);
      was = now;
    }
    expect(ups.length).toBeGreaterThan(8);
    for (let i = 2; i < ups.length; i++) expect(ups[i]! - ups[i - 2]!).toBeGreaterThan(1);
  });
  it('is dark where it is parked', () => {
    expect(lightsOf({ agents: [car({ kind: 'train', vehicle: 'locomotive', parked: true })] })).toEqual([]); // prettier-ignore
  });
});

describe('sirens', () => {
  it('turn a red and a blue beam, back to back', () => {
    const [red, blue] = lightsOf({ agents: [police(3)] });
    expect(red!.colors[0][0]).toBeGreaterThan(red!.colors[0][2]!);
    expect(blue!.colors[0][2]).toBeGreaterThan(blue!.colors[0][0]!);
    expect(red!.way![0]).toBeCloseTo(-blue!.way![0]);
    expect(red!.way![1]).toBeCloseTo(-blue!.way![1]);
  });
  it('light the street from two vehicles at most, those nearest to the middle, and one in a storm', () => {
    const agents = [police(1, 30), police(2, 5), police(3, -9)];
    const from = (over: object = {}) =>
      new Set(lightsOf({ agents, ...over }).map(({ at }) => at[0]));
    expect(from()).toEqual(new Set([5, -9]));
    expect(from({ storms: false })).toEqual(new Set([5, -9]));
    expect(from({ storms: true })).toEqual(new Set([5]));
    // One without its lamps on throws nothing, and a tow truck's amber ones are none of these.
    expect(lightsOf({ agents: [car({ vehicle: 'police' })] })).toEqual([]);
    expect(lightsOf({ agents: [{ ...police(1), parked: true }] })).toEqual([]);
    const beacon = { half: 0, colors: [0, 0] } as const;
    expect(lightsOf({ agents: [car({ vehicle: 'towtruck', beacon })] })).toEqual([]);
  });
  it('pass from one vehicle to another without a jump', () => {
    // The third comes nearer than the second.
    const brightOf = (lng: number) =>
      new Map(lightsOf({ agents: [police(1), police(2, 20), police(3, lng)] }).map(({ at, share }) => [at[0], share])); // prettier-ignore
    expect(brightOf(30).get(20)).toBe(1);
    expect(brightOf(20.4).get(20)).toBeCloseTo(0.1);
    expect(brightOf(19.6).get(19.6)).toBeCloseTo(0.1);
    expect(brightOf(19.6).has(20)).toBe(false);
  });
  it('stand still with one that is inspected', () => {
    const wayAt = (time: number, late?: number) => {
      const agent = police(1);
      return lightsOf({ time, agents: [{ ...agent, beacon: { ...agent.beacon!, ...(late && { late }) } }] })[0]!.way![0]; // prettier-ignore
    };
    expect(wayAt(5, 3)).toBeCloseTo(wayAt(2));
    expect(wayAt(5)).not.toBeCloseTo(wayAt(2));
  });
  it('light no place up more than twice a second, wherever two of them stand', () => {
    const agents = [police(1), police(2, 12)];
    // As bright as it looks beside no other light, where it is told the best.
    const brightAt = ([x, y]: readonly [number, number], time: number) =>
      seenOf(
        lightsOf({ agents, time }).reduce((sum, light) => {
          const { at, way = [0, 0], ahead = 0, half = 0, widens = 0, source } = light;
          const [wayX, wayY] = way;
          const beam = { ...DARK, ...source, form: Form.beam, half, widens, wayX, wayY };
          const from = { x: at[0] + wayX * ahead, y: at[1] + wayY * ahead };
          const ray = { light: 0, fromX: 0, fromY: 0, far: 0 };
          return sum + rayTo({ ...beam, ...from, reach: reachOf(source, ENDS) }, x, y, ray).light;
        }, 0),
      );
    const seconds = 14,
      step = 1 / 30;
    for (const place of [
      [6, 3],
      [6, -8],
      [15, 4],
      [-5, 1],
      [6, 0.5],
      [3, 2],
      [9, -5],
      [18, 1],
    ] as const) {
      // prettier-ignore
      const ups: number[] = [];
      let low = Infinity,
        rises = false;
      for (let time = 0; time < seconds; time += step) {
        const now = brightAt(place, time);
        if (!rises && now > low + 0.05) {
          ups.push(time);
          rises = true;
          low = now;
        } else if (rises) {
          if (now < low - 0.05) rises = false;
          low = rises ? Math.max(low, now) : now;
        } else low = Math.min(low, now);
      }
      expect(ups.length, place.join()).toBeGreaterThan(4);
      // The third one never comes within a second of the first.
      for (let i = 2; i < ups.length; i++) expect(ups[i]! - ups[i - 2]!, place.join()).toBeGreaterThan(1); // prettier-ignore
    }
  });
});

it('has a line of fire light both sides of it, as strongly as it burns', () => {
  const line = { at: [0, 0], before: [0, -1], half: 7, strength: 0.5 };
  const [light] = lightsOf({ fieldFires: [line] });
  expect(light).toMatchObject({ way: [0, 1], half: 7, both: true });
  expect(light!.share).toBeCloseTo(0.5);
  expect(light!.source).toBe(SOURCES.field);
});

it('has the light of the billboards as they tell it', () => {
  const light = { at: [0, 0], source: { high: 9, candela: 5000, size: 5 }, colors: [[1, 1, 1], [1, 1, 1]] }; // prettier-ignore
  expect(lightsOf({ boardLights: [light] })).toEqual([light]);
});
