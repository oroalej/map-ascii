import { QUARTER_NAMES } from '@atlas/shared';
import { expect, it } from 'vitest';
import { LAMPLIGHT } from '../shaders/drawings/lamplight';
import { PANES } from './shaders';

/** As the shader has it (`paneAt`). */
const paneOf = ([r, g, b]: readonly [number, number, number]) =>
  b > PANES.screen * r
    ? 'screen'
    : g > r && b > g
      ? 'cool'
      : r > PANES.warm[0] * b && r > PANES.warm[1] * g
        ? 'warm'
        : undefined;

it('has every lamp of every quarter lie in the water, and none as a television', () => {
  for (const quarter of QUARTER_NAMES) {
    const { most, some } = LAMPLIGHT[quarter];
    for (const lamp of [most, some]) expect(['warm', 'cool'], quarter).toContain(paneOf(lamp));
  }
  expect(paneOf(LAMPLIGHT.center.most)).toBe('cool');
  expect(paneOf(LAMPLIGHT.town.most)).toBe('warm');
  // The palest a television gets.
  expect(paneOf([0.7, 0.92, 1])).toBe('screen');
});
