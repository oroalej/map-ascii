import type { Atlas } from '@atlas/renderer';
import { HAPPENING_ZOOM, zoomLevel } from '@atlas/shared';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SMALL_SCREEN } from '@/lib/screen';
import { useLifeStore } from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from '@/state/store';
import { Happenings } from './Happenings';

let container: HTMLDivElement, root: Root;
let media: { reduced: boolean; phone: boolean }, burning: boolean;
const listeners = new Set<() => void>();
const startFire = vi.fn<() => boolean>();
const zoomTo = (zoom: number) => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom } });
const show = () => act(() => root.render(createElement(Happenings)));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  media = { reduced: false, phone: false };
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === SMALL_SCREEN ? media.phone : media.reduced,
    addEventListener() {},
    removeEventListener() {},
  }));
  burning = false;
  startFire.mockReset().mockReturnValue(true);
  useAtlasInstance.setState({
    atlas: {
      on: (event: string, changed: () => void) => {
        if (event === 'outagechange') return () => {};
        expect(event).toBe('firechange');
        listeners.add(changed);
        return () => listeners.delete(changed);
      },
      isBurning: () => burning,
      isBrownout: () => false,
      startFire,
    } as unknown as Atlas,
  });
  useLifeStore.setState({ enabled: true });
  useMenuStore.setState({ open: true });
  zoomTo(18);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  expect(listeners.size).toBe(0);
  useAtlasInstance.setState({ atlas: null });
  useAtlasStore.setState(initialAtlasState());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const brownout = () => container.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
const button = () => container.querySelector<HTMLButtonElement>('button:not([aria-pressed])')!;
const ask = () => act(() => button().click());
const wait = (seconds: number) => act(() => void vi.advanceTimersByTime(seconds * 1000));
const burns = (now: boolean) =>
  act(() => {
    burning = now;
    for (const changed of [...listeners]) changed();
  });
const status = () => container.querySelector('[role=status]')!.textContent;
const reason = () => {
  const id = container.querySelector('[role=group]')!.getAttribute('aria-describedby');
  return id && document.getElementById(id)!.textContent;
};

it('sets a house on fire, and says so until it is out', () => {
  show();
  expect([button().textContent, button().disabled, reason()]).toEqual(['House fire', false, null]);
  button().focus();
  ask();
  expect(startFire).toHaveBeenCalledTimes(1);
  burns(true);
  expect(button().textContent).toBe('Burning');
  expect(button().ariaDisabled).toBe('true');
  // Whoever pressed it with a key is still there.
  expect(document.activeElement).toBe(button());
  ask();
  expect(startFire).toHaveBeenCalledTimes(1);
  wait(60);
  expect(status()).toBe('');
  // The menu stays: on a wide screen it is beside the fire.
  expect(useMenuStore.getState().open).toBe(true);
  burns(false);
  expect(button().textContent).toBe('House fire');
  ask();
  expect(startFire).toHaveBeenCalledTimes(2);
});

it('says so where no house can catch fire, for a while', () => {
  show();
  const none = 'No small house near the middle of the view. Move to one, or zoom out a little.';
  ask();
  expect(status()).toBe('');
  burns(false);
  expect(status()).toBe(none);
  wait(8);
  expect(status()).toBe('');
  // The map may never say so. One that comes late after all takes it back, and so does another try.
  ask();
  wait(9.9);
  expect(status()).toBe('');
  wait(0.2);
  expect(status()).toBe(none);
  burns(true);
  expect(status()).toBe('');
  wait(60);
  burns(false);
  // The end of one is no answer to them.
  expect(status()).toBe('');
  ask();
  burns(false);
  ask();
  expect(status()).toBe('');
  startFire.mockReturnValue(false);
  ask();
  expect(status()).toBe('Not just now. Try again in a moment.');
});

it('gives way to the fire on a phone, but only to one asked for', () => {
  media.phone = true;
  show();
  burns(true);
  burns(false);
  expect(useMenuStore.getState().open).toBe(true);
  ask();
  expect(useMenuStore.getState().open).toBe(true);
  burns(true);
  expect(useMenuStore.getState().open).toBe(false);
});

it('says why it cannot be', () => {
  show();
  const cannot = (why: string) => {
    expect(button().disabled).toBe(true);
    expect(reason()).toBe(why);
  };
  expect(zoomLevel(HAPPENING_ZOOM)).toBe('Street');
  act(() => zoomTo(HAPPENING_ZOOM - 0.1));
  cannot('Zoom in to a street for a house fire.');
  // A brownout flies to a traffic light from any height.
  expect([brownout().textContent, brownout().disabled]).toEqual(['[ ] Brownout', false]);
  expect(brownout().getAttribute('aria-describedby')).toBeNull();
  act(() => zoomTo(HAPPENING_ZOOM));
  expect([button().disabled, reason()]).toEqual([false, null]);
  act(() => useLifeStore.setState({ enabled: false }));
  cannot('Turn Life on first.');
  expect(brownout().disabled).toBe(true);
  expect(document.getElementById(brownout().getAttribute('aria-describedby')!)!.textContent).toBe(
    'Turn Life on first.',
  );
  act(() => root.unmount());
  media.reduced = true;
  root = createRoot(container);
  show();
  cannot('Off while your system asks for reduced motion.');
});
