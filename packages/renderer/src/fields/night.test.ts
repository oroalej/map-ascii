import { OPEN_LOOKS } from '@atlas/shared';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { Look } from './farms';
import { HEDGE_KIND } from './hedges';
import { NIGHT, nightGlsl } from './night';

/** The shader's own function, in script. */
const nightOf = (of: keyof typeof NIGHT, u_day: number) => {
  const glsl = nightGlsl(of);
  const body = glsl.slice(glsl.indexOf('{', glsl.indexOf('nightOf')), glsl.indexOf('// How much'));
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return runInNewContext(`(look, along, lit) => ${body.replace('float ', 'let ')}`, {
    ...{ min: Math.min, max: Math.max },
    ...{ mix, u_day },
  }) as (look: number, along: number, lit: number) => number;
};

it('leaves every crop as it is by day and under a lamp, and dims the bright ones without either', () => {
  for (const of of ['farms', 'open'] as const) {
    const [day, night] = [nightOf(of, 1), nightOf(of, 0)];
    const looks = of === 'farms' ? [...Object.values(Look), HEDGE_KIND] : OPEN_LOOKS.map((_, i) => i); // prettier-ignore
    for (const look of looks) {
      expect([day(look, 1, 0), night(look, 1, 1)]).toEqual([1, 1]);
      const share = of === 'farms' ? NIGHT.farms[look as Look] : NIGHT.open[OPEN_LOOKS[look]!];
      expect(night(look, 1, 0)).toBeCloseTo(share ?? 1);
    }
  }
});

it('dims what comes up out of bare earth only as far as it has grown', () => {
  const night = nightOf('farms', 0);
  const corn = [0, 0.2, 0.5, 1].map((along) => night(Look.corn, along, 0));
  expect(corn[0]).toBe(1);
  expect(corn[1]).toBeLessThan(1);
  expect(corn[1]).toBeGreaterThan(corn[2]!);
  expect(corn[3]).toBe(corn[2]);
  // Gold is gold from its first day on.
  expect(night(Look.gold, 0, 0)).toBe(NIGHT.farms[Look.gold]);
});
