import { expect, it } from 'vitest';
import { cellHashGlsl } from '../shaders/hash';
import { carryGusts, gustAt, gustGlsl, gustOverMap, gustUniforms, GUST, STIR_REACH } from './gusts';
import { FRONT } from './pointer';
import { skyAnchor, skyNoiseGlsl, type Meters } from './sky';
import { windAt } from './wind';

const BREEZE = { from: 45, strength: 'breeze' } as const;
const PLACES: Meters[] = Array.from({ length: 40 }, (_, i) => [
  (i * 937.3) % 8192,
  (i * 2711.9) % 8192,
]);

/** What a breeze does at each place, over `minutes`. */
function watch(minutes: number) {
  let offset: Meters = [0, 0];
  const seen = PLACES.map(() => ({ gusts: 0, seconds: 0, in: false }));
  const dt = 0.2;
  for (let t = 0; t < minutes * 60; t += dt) {
    const wind = windAt(t, BREEZE);
    offset = carryGusts(offset, wind, dt);
    PLACES.forEach((place, i) => {
      const at = seen[i]!;
      const inGust = gustAt(place, offset, wind.dir) > 0.35;
      if (inGust && !at.in) at.gusts++;
      if (inGust) at.seconds += dt;
      at.in = inGust;
    });
  }
  return seen;
}

it('passes everywhere a few times a minute, with lulls between', () => {
  const minutes = 6;
  const seen = watch(minutes);
  const gusts = seen.reduce((sum, at) => sum + at.gusts, 0) / seen.length / minutes;
  const seconds = seen.reduce((sum, at) => sum + at.seconds, 0) / seen.length / minutes;
  expect(gusts).toBeGreaterThan(3);
  expect(gusts).toBeLessThan(7);
  // Of each minute, it is still for most of it.
  expect(seconds).toBeGreaterThan(8);
  expect(seconds).toBeLessThan(24);
  expect(Math.min(...seen.map((at) => at.gusts))).toBeGreaterThan(minutes);
});

it('is carried downwind and never back, wherever the place and however the wind veers', () => {
  let offset: Meters = [4000, 4000];
  for (let t = 0; t < 300; t += 0.25) {
    const wind = windAt(t, BREEZE);
    const next = carryGusts(offset, wind, 0.25);
    const moved = [next[0] - offset[0], next[1] - offset[1]];
    const along = moved[0]! * wind.dir[0] + moved[1]! * wind.dir[1];
    expect(along).toBeCloseTo(wind.strength * GUST.speed * 0.25);
    offset = next;
  }
});

it('shows whoever has a longitude and latitude the gusts the map shows', () => {
  const anchor = skyAnchor([123.1, 13.55, 123.3, 13.7]);
  const wind = { dir: [0.6, 0.8], strength: 0.7 } as const;
  const over = gustOverMap({ anchor, offset: [120, 40] }, wind);
  const east = 123.2 + 300 / (111320 * Math.cos((13.625 * Math.PI) / 180));
  expect(over(east, 13.625)).toBeCloseTo(0.7 * gustAt([300, 0], [120, 40], wind.dir), 1);
  expect(gustOverMap({ anchor, offset: [120, 40] }, { ...wind, strength: 0 })(east, 13.625)).toBe(
    0,
  );
});

it('places the visitor’s gust in canvas px, and leaves it out while the pointer rests', () => {
  const cell = { w: 3, h: 6 },
    shift = { shiftX: 1, shiftY: 2 };
  const wind = { from: 45, dir: [1, 0], strength: 0.7 } as const;
  const cursorWind = { at: [10, 20], dir: [0, 1], strength: 0.5, radius: 8, aspect: 2 } as const;
  const stirred = gustUniforms({ wind, cursorWind }, cell, shift, [7, 12]);
  expect(stirred.u_stir).toEqual([29, 118, 0.5, STIR_REACH * 7]);
  expect(stirred.u_stirDir).toEqual([0, 1]);
  expect(stirred.u_stirFront).toBe(0);
  // One that rolls on by itself: as wide as it is, and less deep.
  const front = gustUniforms(
    { wind, cursorWind: { ...cursorWind, roll: true } },
    cell,
    shift,
    [7, 12],
  );
  expect(front.u_stir).toEqual([29, 118, 0.5, 8 * 3]);
  expect(front.u_stirFront).toBeCloseTo(FRONT - 1);
  expect(gustUniforms({ wind }, cell, shift, [7, 12]).u_stir[2]).toBe(0);
  expect(gustUniforms({ wind: null }, cell, shift, [7, 12]).u_wind).toBe(0);
});

it('reads the same noise in the shaders, with its numbers', () => {
  const source = cellHashGlsl + skyNoiseGlsl + gustGlsl;
  expect(source).toContain(
    `skyNoise(meters - u_gustOffset + (i == 0 ? side : -side), ${GUST.cells}`,
  );
  expect(source).toContain(`smoothstep(${GUST.rim}, ${GUST.crest}, noise)`);
  expect(source).not.toMatch(/undefined|NaN/);
});
