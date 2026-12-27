import { expect, it } from 'vitest';
import { packedGlsl } from './packed';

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
