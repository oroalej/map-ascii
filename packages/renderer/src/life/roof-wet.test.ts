import { expect, it } from 'vitest';
import { glareNow, ROOF_WET, roofFilm, roofFilmGlsl, roofKeeps, type Spot } from './roof-wet';
import { scalarGlsl } from './testing/scalar-glsl';

const SHARES = Array.from({ length: 11 }, (_, i) => i / 10);
const spot = (of: Partial<Spot> = {}): Spot => ({ patch: 0.5, eave: 0, shade: 0, lap: 0, ...of });

it('is wet all over in the rain, drop by drop, and once the streets are soaked', () => {
  const few = SHARES.map((dice) => roofFilm(0, 0.1, 1, dice));
  expect(few).toContain(1);
  expect(few).toContain(0);
  for (const dice of SHARES) expect(roofFilm(0, 0.4, 1, dice * 0.99)).toBe(1);
  // When it stops nothing is dry yet.
  expect(roofFilm(0, 1)).toBe(1);
});

it('dries in patches, sooner than the streets', () => {
  const wet = (streets: number) => SHARES.map((patch) => roofFilm(roofKeeps(spot({ patch })), streets)); // prettier-ignore
  const half = wet(0.6);
  expect(half[0]).toBe(0);
  expect(half.at(-1)).toBeGreaterThan(0);
  expect(half).toEqual([...half].sort((a, b) => a - b));
  for (const film of wet(ROOF_WET.sooner)) expect(film).toBe(0);
});

it('dries last at the eaves, in the shade, on rust and where sheets lap', () => {
  for (const part of ['eave', 'shade', 'lap'] as const)
    expect(roofKeeps(spot({ [part]: 1 }))).toBeGreaterThan(roofKeeps(spot()));
  expect(roofKeeps(spot({ patch: 1, eave: 1, shade: 1, lap: 1 }))).toBeCloseTo(1);
});

it('says the same in the shaders', () => {
  const twin = scalarGlsl(roofFilmGlsl);
  for (const keeps of SHARES)
    for (const wet of SHARES)
      for (const [rains, dice] of [[0, 0.5], [0.05, 0.3], [1, 0.9]] as const) // prettier-ignore
        expect(twin.roofFilm!(keeps, wet, rains, dice)).toBeCloseTo(roofFilm(keeps, wet, rains, dice), 6); // prettier-ignore
  expect(twin.roofKeeps!(0.3, 0.7, 1, 0.2)).toBeCloseTo(
    roofKeeps({ patch: 0.3, eave: 0.7, shade: 1, lap: 0.2 }),
  );
});

it('has the glare of the sun once the sky opens, and none in the rain or by night', () => {
  const noon = { altitude: 50, daylight: 1, cloudCover: 0, rain: 0 };
  expect(glareNow(noon)).toBe(1);
  expect(glareNow({ ...noon, altitude: 10 })).toBeGreaterThan(0);
  for (const less of [{ altitude: 2 }, { daylight: 0 }, { cloudCover: 1 }, { rain: 0.3 }])
    expect(glareNow({ ...noon, ...less })).toBe(0);
});
