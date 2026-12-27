import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useAtlasInstance } from './store';
import { tourControls, useTourStore } from './tour';
import { useToolStore } from './tools';
import { useUiStore } from './ui';
import { useTourPlayer } from './useTourPlayer';
afterEach(() => {
  vi.unstubAllGlobals();
});
it.each([false, true])(
  'keeps T available before tour data loads (has tours %s)',
  async (hasTours) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    let finish!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((done) => {
            finish = done;
          }),
      ),
    );
    useAtlasInstance.setState({ atlas: null });
    function Probe() {
      useTourPlayer(`keyboard-${hasTours}`, hasTours);
      return null;
    }
    const root = createRoot(document.createElement('div'));
    try {
      act(() => root.render(createElement(Probe)));
      expect(fetch).not.toHaveBeenCalled();
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', cancelable: true }));
      });
      expect(useTourStore.getState().menuOpen).toBe(hasTours);
      expect(fetch).toHaveBeenCalledTimes(hasTours ? 1 : 0);
      if (hasTours) {
        await act(async () => {
          finish({ ok: true, json: () => Promise.resolve([]) } as Response);
          await Promise.resolve();
        });
        expect(useTourStore.getState()).toMatchObject({
          menuOpen: true,
          dataStatus: 'ready',
          tours: [],
        });
      }
    } finally {
      act(() => root.unmount());
    }
    expect(useTourStore.getState().city).toBeNull();
  },
);

it('ends a tour with Escape from a list too, but not when Escape gets off a ride', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const exit = vi.spyOn(tourControls, 'exit').mockImplementation(() => {});
  useAtlasInstance.setState({ atlas: null });
  function Probe() {
    useTourPlayer('ride', true);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const escape = () =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  act(() => root.render(createElement(Probe)));
  act(() => useUiStore.setState({ following: { label: 'Jeepney (simulated)' } }));
  exit.mockClear();
  act(() => void escape());
  expect(exit).not.toHaveBeenCalled();
  // Nor when it puts away what clicks set off.
  act(() => useUiStore.setState({ following: null }));
  act(() => useToolStore.setState({ on: 'fire' }));
  act(() => void escape());
  expect(exit).not.toHaveBeenCalled();
  act(() => useToolStore.setState({ on: null }));
  act(() => useUiStore.setState({ following: { label: 'Jeepney (simulated)', lost: true } }));
  act(() => void escape());
  expect(exit).toHaveBeenCalledOnce();
  // As with the speech translation, which has no use for the key.
  const select = document.body.appendChild(document.createElement('select'));
  select.focus();
  act(() => void escape());
  expect(exit).toHaveBeenCalledTimes(2);
  select.remove();
  act(() => root.unmount());
  useUiStore.setState({ following: null });
  exit.mockRestore();
});
