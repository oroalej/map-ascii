import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chooseTilt, loadTiltPref, saveTiltPref, TILT, useTiltStore } from './tilt';
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());
it('defaults to off, and shows and remembers each choice', () => {
  expect(useTiltStore.getState().choice).toBe(0);
  expect(loadTiltPref()).toBe(0);
  for (const choice of [TILT.on, TILT.off]) {
    chooseTilt(choice);
    expect(useTiltStore.getState().choice).toBe(choice);
    expect(loadTiltPref()).toBe(choice);
  }
});
it('takes the 30% of before for on', () => {
  window.localStorage.setItem('atlas.tilt', '30');
  expect(loadTiltPref()).toBe(TILT.on);
});
it('rejects malformed or unknown preferences', () => {
  for (const raw of ['not json', 'null', '{}', '20', '"30"']) {
    window.localStorage.setItem('atlas.tilt', raw);
    expect(loadTiltPref()).toBe(0);
  }
});
it('works when browser storage is unavailable', () => {
  for (const method of ['getItem', 'setItem'] as const)
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new Error('blocked');
    });
  expect(loadTiltPref()).toBe(0);
  expect(() => saveTiltPref(TILT.on)).not.toThrow();
});
