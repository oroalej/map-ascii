import type { Atlas } from '@atlas/renderer';
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSoundStore } from '@/state/sound';
import { useAtlasInstance } from '@/state/store';
import { LifeControls } from './LifeControls';
import { Soundscape } from './Soundscape';

const stop = vi.hoisted(() => vi.fn());
const startSoundscape = vi.hoisted(() => vi.fn(() => stop));
vi.mock('@/lib/sound/soundscape', () => ({ startSoundscape }));

const closed = vi.fn(() => Promise.resolve());
class FakeContext {
  state = 'running';
  resume = () => Promise.resolve();
  close = closed;
}
// Its switch stands beside the brownout's, which asks for one.
const atlas = { on: () => () => {}, isBrownout: () => false } as unknown as Atlas;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  useAtlasInstance.setState({ atlas });
  container = document.createElement('div');
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  useAtlasInstance.setState({ atlas: null });
  useSoundStore.setState({ enabled: false });
});

/** The sound, with its switch while the menu is open. */
const render = (root: Root, menu = true) =>
  act(async () => {
    root.render(
      createElement(
        Fragment,
        null,
        createElement(Soundscape, { city: 'fixture' }),
        menu && createElement(LifeControls),
      ),
    );
    await Promise.resolve();
  });
const mount = async () => {
  const root = createRoot(container);
  await render(root);
  return root;
};
const sound = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.endsWith(' Sound'));
const click = () => act(() => sound()!.click());
const pressed = () => sound()!.getAttribute('aria-pressed');

it('is off at first, plays while on, and remembers the choice', async () => {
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

it('plays on while the menu is closed around its switch', async () => {
  const root = await mount();
  click();
  await vi.waitFor(() => expect(startSoundscape).toHaveBeenCalledTimes(1));
  await render(root, false);
  expect(sound()).toBeUndefined();
  await render(root);
  expect(pressed()).toBe('true');
  expect(startSoundscape).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();
  click();
  expect(stop).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
