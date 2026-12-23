import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Atlas } from '@atlas/renderer';
import { useAtlasInstance } from '@/state/store';
import { useUiStore } from '@/state/ui';
import { FollowChip } from './FollowChip';

let container: HTMLElement;
let root: Root;
let small: boolean;
const stopFollowing = vi.fn(() => useUiStore.setState({ following: null }));
const status = () => container.querySelector('[role="status"]')?.textContent;

beforeEach(() => {
  small = false;
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({
    matches: small,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  useAtlasInstance.setState({ atlas: { stopFollowing } as unknown as Atlas });
  useUiStore.setState({ following: { label: 'Jeepney (simulated)' }, factsVisible: false });
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  useAtlasInstance.setState({ atlas: null });
  useUiStore.setState({ following: null, factsVisible: false });
  stopFollowing.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('names who is followed, switches, and stops with focus back on the map', () => {
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.tabIndex = 0;
  act(() => root.render(createElement(FollowChip)));
  expect(status()).toBe('Following: Jeepney (simulated)');
  act(() => useUiStore.setState({ following: { label: 'Person (simulated)' } }));
  expect(status()).toBe('Following: Person (simulated)');
  const button = container.querySelector('button')!;
  expect(button.title).toContain('Esc');
  button.focus();
  act(() => button.click());
  expect(stopFollowing).toHaveBeenCalledOnce();
  expect(container.textContent).toBe('');
  expect(document.activeElement).toBe(canvas);
});

it('says that the followed one went out of sight, then disappears', () => {
  act(() => root.render(createElement(FollowChip)));
  act(() => useUiStore.setState({ following: { label: 'Jeepney (simulated)', lost: true } }));
  expect(status()).toBe('Jeepney went out of sight');
  expect(container.querySelector('button')).toBeNull();
  act(() => void vi.advanceTimersByTime(3900));
  expect(status()).toBe('Jeepney went out of sight');
  act(() => void vi.advanceTimersByTime(200));
  expect(container.textContent).toBe('');
  expect(useUiStore.getState().following).toBeNull();
});

it('a new follow during the notice outlives its timer', () => {
  useUiStore.setState({ following: { label: 'Jeepney (simulated)', lost: true } });
  act(() => root.render(createElement(FollowChip)));
  act(() => void vi.advanceTimersByTime(3000));
  act(() => useUiStore.setState({ following: { label: 'Bus (simulated)' } }));
  act(() => void vi.advanceTimersByTime(5000));
  expect(status()).toBe('Following: Bus (simulated)');
});

it('makes way for the facts sheet on phones', () => {
  small = true;
  act(() => root.render(createElement(FollowChip)));
  expect(status()).toContain('Following');
  act(() => useUiStore.setState({ factsVisible: true }));
  expect(container.textContent).toBe('');
});

it('lifts clear of the HUD', () => {
  const hud = document.body.appendChild(document.createElement('div'));
  hud.setAttribute('data-follow-obstacle', '');
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return (
      this === hud
        ? { left: 12, right: 350, top: 400, bottom: 640 }
        : { left: 40, right: 340, top: 600, bottom: 640 }
    ) as DOMRect;
  });
  act(() => root.render(createElement(FollowChip)));
  const chip = container.firstElementChild as HTMLElement;
  expect(chip.style.getPropertyValue('--follow-lift')).toBe('248px');
});
