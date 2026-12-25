import { describe, expect, it } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { FIRE_LINE, SIREN_LIGHT, shining, TRAIN_LIGHT, type Shine } from './sources';

/** A degree is a m here, and eight px; the middle of the view is at 0, 0. */
const frame = (over: object = {}) =>
  ({
    agents: [],
    time: 0,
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
  ({ kind: 'vehicle', lng, lat: 0, flap: 0, ahead: [lng + 1, 0], side: [lng, -1], ...over }) as VisibleAgent; // prettier-ignore
const police = (id: number, lng = 0) =>
  car({ vehicle: 'police', beacon: { half: 0, colors: [0, 1] }, inspectionId: id }, lng);

describe('a train', () => {
  it('throws a beam ahead of its engine, and light out of both sides of a coach', () => {
    const [beam, ...none] = lightsOf({ agents: [car({ kind: 'train', vehicle: 'locomotive' })] });
    expect(none).toEqual([]);
    expect(beam).toMatchObject({ way: [1, 0], ahead: VEHICLES.locomotive.length / 2, widens: TRAIN_LIGHT.beam.widens }); // prettier-ignore
    const windows = lightsOf({ agents: [car({ kind: 'train', vehicle: 'coach' })] });
    expect(windows).toHaveLength(2);
    expect(windows[0]!.way![1]).toBe(1);
    expect(windows[1]!.way![1]).toBe(-1);
    for (const { windows: apart } of windows) expect(apart).toBe(TRAIN_LIGHT.windows.apart);
  });
  it('is dark where it is parked', () => {
    expect(lightsOf({ agents: [car({ kind: 'train', vehicle: 'locomotive', parked: true })] })).toEqual([]); // prettier-ignore
  });
});

describe('sirens', () => {
  it('turn a red and a blue beam, back to back', () => {
    const [red, blue] = lightsOf({ agents: [police(3)] });
    expect(red!.colors[0]![0]).toBeGreaterThan(red!.colors[0]![2]!);
    expect(blue!.colors[0]![2]).toBeGreaterThan(blue!.colors[0]![0]!);
    expect(red!.way![0]).toBeCloseTo(-blue!.way![0]);
    expect(red!.way![1]).toBeCloseTo(-blue!.way![1]);
  });
  it('light the street from two vehicles at most, those nearest to the middle, and one in a storm', () => {
    const agents = [police(1, 30), police(2, 5), police(3, -9)];
    const from = (over: object = {}) =>
      new Set(lightsOf({ agents, ...over }).map(({ at }) => at[0]));
    expect(from()).toEqual(new Set([5, -9]));
    expect(from({ blackout: undefined })).toEqual(new Set([5, -9]));
    expect(from({ blackout: false })).toEqual(new Set([5]));
    // One without its lamps on throws nothing.
    expect(lightsOf({ agents: [car({ vehicle: 'police' })] })).toEqual([]);
  });
  it('light no place up more than twice a second, wherever two of them stand', () => {
    const { reach, half, widens } = SIREN_LIGHT;
    const agents = [police(1), police(2, 12)];
    const brightAt = ([x, y]: readonly [number, number], time: number) =>
      lightsOf({ agents, time }).reduce((sum, { at, way = [0, 0], bright }) => {
        // As the shader has it (shaders.ts `castFragment`), in m right and down.
        const [dx, dy] = [x - at[0], y - at[1]];
        const front = dx * way[0] + dy * way[1];
        if (front <= 0) return sum;
        const across = (dx * way[1] - dy * way[0]) / (half + widens * front);
        const far = Math.max(0, 1 - Math.hypot(dx, dy) / reach) ** 1.1;
        return sum + bright * far * Math.max(0, 1 - across * across) ** 2;
      }, 0);
    const seconds = 14,
      step = 1 / 30;
    for (const place of [
      [6, 3],
      [6, -8],
      [15, 4],
      [-5, 1],
      [6, 0.5],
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
      expect(ups.length, `${place}`).toBeGreaterThan(4);
      // The third one never comes within a second of the first.
      for (let i = 2; i < ups.length; i++) expect(ups[i]! - ups[i - 2]!, `${place}`).toBeGreaterThan(1); // prettier-ignore
    }
  });
});

it('has a line of fire light both sides of it, as strongly as it burns', () => {
  const line = { at: [0, 0], before: [0, -1], half: 7, strength: 0.5 };
  const [light] = lightsOf({ fieldFires: [line] });
  expect(light).toMatchObject({ way: [0, 1], half: 7, both: true });
  expect(light!.bright).toBeCloseTo(FIRE_LINE.bright / 2);
});
