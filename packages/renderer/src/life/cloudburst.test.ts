import { expect, it } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import { showerOver, showerUniforms, type Cloudburst } from './cloudburst';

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
  expect(some.u_showers).toHaveLength(16);
  expect(some.u_soaked).toEqual([0.5, 0, 0, 0]);
  // Enough for the shaders to look, too little to rain; and the city's own stays what it is.
  expect('u_rain' in some && some.u_rain).toBeGreaterThan(0);
  expect('u_rain' in some && some.u_rain).toBeLessThan(0.001);
  expect(uniforms(bursts, 0.6)).toMatchObject({ u_rain: 0.6, u_wet: 0.3 });
});
