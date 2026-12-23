import type { Atlas } from '@atlas/renderer';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useSoundStore } from '@/state/sound';
import { useAtlasInstance } from '@/state/store';
import { SoundControl } from './SoundControl';

const stop = vi.hoisted(() => vi.fn());
const startSoundscape = vi.hoisted(() => vi.fn(() => stop));
vi.mock('@/lib/sound/soundscape', () => ({ startSoundscape }));
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  useAtlasInstance.setState({ atlas: null });
  useSoundStore.setState({ enabled: false });
});

const closed = vi.fn(() => Promise.resolve());
class FakeContext {
  state = 'running';
  resume = () => Promise.resolve();
  close = closed;
}

it('is off at first, plays while on, and remembers the choice', async () => {
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const atlas = {} as Atlas;
  useAtlasInstance.setState({ atlas });
  const container = document.createElement('div');
  const mount = async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(SoundControl, { city: 'fixture' }));
      await Promise.resolve();
    });
    return root;
  };
  const click = () => act(() => container.querySelector('button')!.click());
  const pressed = () => container.querySelector('button')!.getAttribute('aria-pressed');

  let root = await mount();
  expect(pressed()).toBe('false');
  expect(startSoundscape).not.toHaveBeenCalled();
  click();
  expect(pressed()).toBe('true');
  await vi.waitFor(() =>
    expect(startSoundscape).toHaveBeenCalledWith(
      atlas,
      'fixture',
      undefined,
      expect.any(FakeContext),
    ),
  );
  act(() => root.unmount());
  expect(stop).toHaveBeenCalledTimes(1);

  useSoundStore.setState({ enabled: false });
  root = await mount();
  expect(pressed()).toBe('true');
  await vi.waitFor(() => expect(startSoundscape).toHaveBeenCalledTimes(2));
  click();
  expect(stop).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
  root = await mount();
  expect(pressed()).toBe('false');
  // Off again before the sounds have loaded: nothing starts, and the context is let go.
  click();
  click();
  expect(closed).toHaveBeenCalledTimes(1);
  await act(() => new Promise((done) => setTimeout(done)));
  expect(startSoundscape).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
});
