import type { Atlas } from '@atlas/renderer';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SMALL_SCREEN } from '@/lib/screen';
import { useLifeStore } from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { useAtlasInstance } from '@/state/store';
import { tourControls } from '@/state/tour';
import { BrownoutToggle } from './BrownoutToggle';

let container: HTMLDivElement, root: Root;
let phone: boolean, dark: boolean;
const changed = new Set<() => void>();
const outage = (on: boolean) =>
  act(() => {
    dark = on;
    changed.forEach((change) => change());
  });
const startBrownout = vi.fn();
const endBrownout = vi.fn();
const button = () => container.querySelector('button')!;
const click = () => act(() => button().click());

beforeEach(() => {
  phone = dark = false;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === SMALL_SCREEN && phone,
    addEventListener() {},
    removeEventListener() {},
  }));
  useAtlasInstance.setState({
    atlas: {
      on: (event: string, change: () => void) => {
        if (event === 'outagechange') changed.add(change);
        return () => changed.delete(change);
      },
      isBrownout: () => dark,
      startBrownout,
      endBrownout,
    } as unknown as Atlas,
  });
  useLifeStore.setState({ enabled: true });
  useMenuStore.setState({ open: true });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(createElement(BrownoutToggle)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasInstance.setState({ atlas: null });
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  expect(changed.size).toBe(0);
});

it('starts a brownout, is on for as long as one lasts, whoever cut it, and ends it', () => {
  const grab = vi.spyOn(tourControls, 'grab');
  click();
  expect(startBrownout).toHaveBeenCalledOnce();
  // The renderer may fly there, which a tour would undo.
  expect(grab).toHaveBeenCalledOnce();
  // Not before the lights are out: it can take a flight.
  expect(button().ariaPressed).toBe('false');
  outage(true);
  expect(button().ariaPressed).toBe('true');
  expect(button().textContent).toBe('[x] Brownout');
  click();
  expect(endBrownout).toHaveBeenCalledOnce();
  expect(startBrownout).toHaveBeenCalledOnce();
  outage(false);
  expect(button().ariaPressed).toBe('false');
  expect(useMenuStore.getState().open).toBe(true);
});

it('takes the menu off the junction on a phone, but not when the power goes by itself', () => {
  act(() => root.unmount());
  phone = true;
  root = createRoot(container);
  act(() => root.render(createElement(BrownoutToggle)));
  outage(true);
  click();
  expect(endBrownout).toHaveBeenCalledOnce();
  outage(false);
  expect(useMenuStore.getState().open).toBe(true);
  click();
  expect(startBrownout).toHaveBeenCalledOnce();
  expect(useMenuStore.getState().open).toBe(false);
});

it('needs Life', () => {
  expect(button().disabled).toBe(false);
  act(() => useLifeStore.setState({ enabled: false }));
  expect(button().disabled).toBe(true);
  click();
  expect(startBrownout).not.toHaveBeenCalled();
});
