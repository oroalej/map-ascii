import { expect, it } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import { fallsAt, MOST_BURSTS, showerOver, showerUniforms, type Cloudburst } from './cloudburst';

const showers = [
  { id: 1, x: 100, y: 100, reach: 10, rain: 1, wet: 0.5 },
  { id: 2, x: 112, y: 100, reach: 10, rain: 0.4, wet: 1 },
];

it('rains on its round, less towards the rim, and nowhere else', () => {
  const over = (x: number, y = 100) => showerOver(showers.slice(0, 1), { x, y });
  expect(over(100)).toBe(1);
  expect(over(107)).toBe(1);
  expect(over(100, 91)).toBeGreaterThan(0.3);
  expect(over(100, 91)).toBeLessThan(0.7);
  expect(over(100, 89)).toBe(0);
  expect(showerOver([], { x: 100, y: 100 })).toBe(0);
});

it('takes the hardest rain, and the wettest ground, where two meet', () => {
  expect(showerOver(showers, { x: 106, y: 100 })).toBe(1);
  expect(showerOver(showers, { x: 106, y: 100 }, 'wet')).toBe(1);
});

it('knows what falls on a place of the map, from the sky and from a little cloud', () => {
  const at = [123.19, 13.62] as const;
  const cloud: Cloudburst = { id: 1, at, radiusM: 10, rain: 0.2, wet: 0.9 };
  const city = { rain: 0.5, wet: 0.1 };
  expect(fallsAt(at, [], city)).toEqual(city);
  expect(fallsAt(at, [cloud], city)).toEqual({ rain: 0.5, wet: 0.9 });
  // 5 m to the east it is as wet, and 20 m to the east or the south it is not.
  const meters = (east: number, south: number) =>
    [at[0] + east / 108_200, at[1] - south / 111_320] as const;
  expect(fallsAt(meters(5, 0), [cloud], city).wet).toBeCloseTo(0.9);
  for (const far of [meters(20, 0), meters(0, 20)])
    expect(fallsAt(far, [cloud], city)).toEqual(city);
});

it('gives the drawings their places in canvas px, and nothing at all without any', () => {
  const uniforms = (bursts: Cloudburst[], rain = 0) =>
    showerUniforms({
      weather: { rain, wet: 0.3, wind: null, bursts },
      placement: { toCell: (lng: number, lat: number) => [lng, lat] },
      view: { cellDev: { w: 7, h: 11 } },
      grid: { shiftX: 3, shiftY: 4 },
      metersPerPx: 0.1,
    } as unknown as DrawingFrame);
  const none = uniforms([]);
  expect(none).toMatchObject({ u_showerCount: 0 });
  expect(none).not.toHaveProperty('u_rain');

  const bursts = [{ id: 1, at: [10, 20], radiusM: 6, rain: 0.8, wet: 0.5 }] as Cloudburst[];
  const some = uniforms(bursts);
  expect(some.u_showerCount).toBe(1);
  expect(some.u_showers.slice(0, 4)).toEqual([67, 216, 60, 0.8]);
  expect(some.u_showers).toHaveLength(4 * MOST_BURSTS);
  expect(some.u_soaked).toEqual([0.5, 0, 0, 0, 0, 0]);
  // Enough for the shaders to look, too little to rain; and the city's own stays what it is.
  expect('u_rain' in some && some.u_rain).toBeGreaterThan(0);
  expect('u_rain' in some && some.u_rain).toBeLessThan(0.001);
  expect(uniforms(bursts, 0.6)).toMatchObject({ u_rain: 0.6, u_wet: 0.3 });
});

it('hides the city’s rain from the drawings while its edge still sweeps over, but has them look for it', () => {
  const front = { at: [10, 20], way: [1, 0], far: 5, speed: 20, age: 1, rain: 0.9, damp: 0.2 };
  const uniforms = showerUniforms({
    weather: { rain: 0.9, wet: 0.3, wind: null, bursts: [], front },
    placement: { toCell: (lng: number, lat: number) => [lng, lat] },
    view: { cellDev: { w: 7, h: 11 } },
    grid: { shiftX: 3, shiftY: 4 },
    metersPerPx: 0.1,
  } as unknown as DrawingFrame) as Record<string, unknown>;
  expect(uniforms['u_rain']).toBeGreaterThan(0);
  expect(uniforms['u_rain']).toBeLessThan(0.001);
  // Five meters on from its place, 50 px to the east, and going that way.
  expect(uniforms['u_front']).toEqual([117, 216, 1, 0]);
  // It still is as wet before it as the last rain has left it.
  expect(uniforms['u_fronted']).toEqual([0.9, 0.3, expect.closeTo(70), 0.2]);
});
