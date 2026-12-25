import type { Hills } from '@atlas/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { askForHills, SlopesState } from './slopes';
import type { AtlasState } from './state';

vi.mock('./view', () => ({ viewBounds: () => [0, 0, 1, 1], groundAt: () => [0, 0] }));
beforeEach(() => void vi.useFakeTimers({ toFake: ['performance'] }));
afterEach(() => void vi.useRealTimers());

const atlas = (hills: () => Promise<Hills>, rises = true) => {
  const slopes = new SlopesState();
  const setHills = vi.fn();
  slopes.mountain = { rises: () => rises, setHills } as unknown as NonNullable<SlopesState['mountain']>;
  return { state: { slopes, options: { hills }, readyMs: 0, drawDirty: false } as unknown as AtlasState, setHills };
}; // prettier-ignore
const settled = () => new Promise<void>((done) => setImmediate(done));

it('asks for the hills once, when the mountain is in view', async () => {
  const hills = vi.fn(() => Promise.resolve({} as Hills));
  askForHills(atlas(hills, false).state);
  expect(hills).not.toHaveBeenCalled();
  const { state, setHills } = atlas(hills);
  askForHills(state);
  askForHills(state);
  await settled();
  vi.advanceTimersByTime(3_600_000);
  askForHills(state);
  expect(hills).toHaveBeenCalledOnce();
  expect(setHills).toHaveBeenCalledOnce();
  expect(state.drawDirty).toBe(true);
});

it('asks again some time after that has failed', async () => {
  const hills = vi.fn(() => Promise.reject<Hills>(new Error('offline')));
  const { state } = atlas(hills);
  askForHills(state);
  await settled();
  askForHills(state);
  expect(hills).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(31_000);
  askForHills(state);
  expect(hills).toHaveBeenCalledTimes(2);
});
