// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { AUTOMATIC_JSON } from '../lib/automatic-json';
import { STARTUP_JSON_BUDGET, startupJsonSize } from './startup-json-budget';

it('counts an eager payload against the cap and excludes resources gated by readiness', () => {
  const read = vi.fn((_suffix: string) => randomBytes(20 * 1024));
  // The tiles are drawn by the quarters and the roofs' colors, so those come with the first of them.
  expect(startupJsonSize(read)).toBeGreaterThan(0);
  expect(read.mock.calls.flat()).toEqual(['quarters', 'roofs']);
  // A city whose neighborhoods are all alike, with roofs nobody has measured, has none.
  expect(startupJsonSize(() => undefined)).toBe(0);
  read.mockClear();
  const waits = { ...AUTOMATIC_JSON, quarters: 'first-tile', roofs: 'first-tile' } as const;
  expect(startupJsonSize(read, waits)).toBe(0);
  const size = startupJsonSize(read, { ...waits, subdivisions: 'startup' });
  expect(read).toHaveBeenCalledExactlyOnceWith('subdivisions');
  expect(size < STARTUP_JSON_BUDGET).toBe(false);
});
