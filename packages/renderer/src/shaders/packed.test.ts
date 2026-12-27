import { expect, it } from 'vitest';
import { signVertex } from '../screens/signs';
import { facadeVertex } from './drawings/facades';
import { wallVertex } from './drawings/roofs';
import { shelterVertex } from './drawings/shelter';
import { inkTreeVertex } from './drawings/trees';
import { wallWeatherVertex } from './drawings/wall-weather';
import { packedGlsl } from './packed';
import { castVertex } from './shadows';

const sources = import.meta.glob(['../**/*.ts', '!../**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

it('hands no whole numbers to a shader that takes floats, which ANGLE would compile twice', () => {
  const calls = Object.entries(sources).flatMap(([file, source]) =>
    [...source.matchAll(/vertexAttribPointer\(([^;]*)\);/g)].map((call) => ({
      file,
      call: call[1]!.replace(/\s+/g, ' '),
    })),
  );
  expect(calls.length).toBeGreaterThan(20);
  expect(calls.filter(({ call }) => /gl\.(UNSIGNED_)?(BYTE|SHORT|INT)\b, false/.test(call))).toEqual([]); // prettier-ignore
});

it('makes them whole again', () => {
  expect(packedGlsl).toContain('round(shares * 32767.0)');
  // As a GPU has them, in 32 bits.
  const f = Math.fround;
  for (let short = -32767; short <= 32767; short++)
    if (Math.round(f(f(short / 32767) * 32767)) !== short) expect.fail(`${short}`);
  for (let byte = 0; byte < 256; byte++) expect(Math.round(f(f(byte / 255) * 255))).toBe(byte);
});

it('has every drawing of the walls make their records whole', () => {
  for (const shader of [
    castVertex,
    facadeVertex,
    inkTreeVertex,
    shelterVertex,
    signVertex,
    wallVertex(1),
    wallWeatherVertex,
  ])
    // prettier-ignore
    expect(shader).toMatch(/shorts\(a_(who|tree)\)/);
});
