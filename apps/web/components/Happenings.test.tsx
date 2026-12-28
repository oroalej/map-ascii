import type { Atlas, Tool, ToolChange } from '@atlas/renderer';
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SMALL_SCREEN } from '@/lib/screen';
import { lifeSettings, setMoment, useLifeStore } from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { useAtlasInstance } from '@/state/store';
import { cloudChanged, toolChanged, useToolStore } from '@/state/tools';
import { tourControls } from '@/state/tour';
import { Happenings } from './Happenings';
import { ToolStatus } from './ToolStatus';

let container: HTMLDivElement, root: Root;
let media: { reduced: boolean; phone: boolean; mouse: boolean };
/** The map, as far as it goes: it tells what is on. */
const setTool = vi.fn((on: Tool | null) => toolChanged({ on }));
const show = () =>
  act(() => root.render(createElement(Fragment, null, createElement(Happenings), createElement(ToolStatus)))); // prettier-ignore
const tell = (change: ToolChange) => act(() => toolChanged(change));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  media = { reduced: false, phone: false, mouse: true };
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches:
      query === SMALL_SCREEN
        ? media.phone
        : query.includes('reduced')
          ? media.reduced
          : media.mouse,
    addEventListener() {},
    removeEventListener() {},
  }));
  useAtlasInstance.setState({ atlas: { setTool } as unknown as Atlas });
  useLifeStore.setState({ enabled: true });
  useMenuStore.setState({ open: true });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasInstance.setState({ atlas: null });
  useToolStore.setState({ on: null, said: undefined, cloud: false });
  setTool.mockClear();
  vi.unstubAllGlobals();
});
const buttons = () => [...container.querySelectorAll<HTMLButtonElement>('[role=group] button')];
const NAMES = ['Brownout', 'Fire', 'Lightning', 'Rain', 'Accident', 'Road repair', 'Train', 'Garbage truck', 'Let out', 'Farm work', 'Vendor', 'Kites']; // prettier-ignore
const [BROWNOUT, FIRE] = [0, 1] as const;
const press = (nth: number) => act(() => buttons()[nth]!.click());
/** Which of them are on. */
const pressed = () =>
  buttons().flatMap(({ ariaPressed }, i) => (ariaPressed === 'true' ? [i] : []));
const status = () => container.querySelector('[role=status]')?.textContent;
/** What only a screen reader says after it. */
const ENTER = ' Enter on the map does it in the middle of the view.';
const stop = () => act(() => container.querySelector<HTMLButtonElement>('[aria-keyshortcuts]')!.click()); // prettier-ignore

it('has clicks set one thing off at a time, and says how and how to stop', () => {
  const grab = vi.spyOn(tourControls, 'grab');
  show();
  expect(buttons().map((button) => button.textContent)).toEqual(NAMES.map((name) => `[ ] ${name}`));
  expect(status()).toBeUndefined();
  press(BROWNOUT);
  // A tour would take the map elsewhere.
  expect(grab).toHaveBeenCalledOnce();
  expect(pressed()).toEqual([BROWNOUT]);
  expect(status()).toBe(`Click a block to cut its power, and again to bring it back.${ENTER}`);
  press(FIRE);
  expect(pressed()).toEqual([FIRE]);
  expect(status()).toBe(`Click a building to set it on fire (simulated).${ENTER}`);
  press(FIRE);
  expect([pressed(), status()]).toEqual([[], undefined]);
  press(FIRE);
  stop();
  expect([pressed(), status()]).toEqual([[], undefined]);
  // It stays open beside the map.
  expect(useMenuStore.getState().open).toBe(true);
});

it('says why a click set nothing on fire, until one does', () => {
  show();
  press(FIRE);
  tell({ on: 'fire', said: 'none' });
  expect(status()).toBe('Nothing there can burn. Try a house.');
  tell({ on: 'fire', said: 'full' });
  expect(status()).toMatch(/as many fires/);
  tell({ on: 'fire', said: 'caught' });
  expect(status()).toMatch(/^Click a building/);
});

it('makes way on a phone, where it is a tap', () => {
  Object.assign(media, { phone: true, mouse: false });
  show();
  press(BROWNOUT);
  expect(useMenuStore.getState().open).toBe(false);
  expect(status()).toMatch(/^Tap a block/);
  useMenuStore.setState({ open: true });
  press(BROWNOUT);
  expect(useMenuStore.getState().open).toBe(true);
});

it('needs Life, and all but Brownout a map that moves', () => {
  const disabled = () => buttons().filter((button) => button.disabled).length;
  const reason = () => {
    const id = container.querySelector('[role=group]')!.getAttribute('aria-describedby');
    return id && document.getElementById(id)!.textContent;
  };
  show();
  expect([disabled(), reason()]).toEqual([0, null]);
  act(() => useLifeStore.setState({ enabled: false }));
  expect([disabled(), reason()]).toEqual([NAMES.length, 'Turn Life on first.']);
  act(() => root.unmount());
  useLifeStore.setState({ enabled: true });
  media.reduced = true;
  root = createRoot(container);
  show();
  expect(disabled()).toBe(NAMES.length - 1);
  expect(buttons()[BROWNOUT]!.disabled).toBe(false);
  expect(reason()).toBe('Only Brownout works while your system asks for reduced motion.');
});

it('says how to send the rain cloud away while it is out, and nothing of it once a tool is on', () => {
  show();
  act(() => cloudChanged(true));
  expect(status()).toBe('Click the map to send the rain cloud away.');
  tell({ on: 'fire' });
  expect(status()).toContain('set it on fire');
  tell({ on: null });
  act(() => cloudChanged(false));
  expect(status()).toBeUndefined();
});

it('says what a click called for, and where that is if it is not right there', () => {
  show();
  const from = [123.2, 13.6] as const;
  tell({ on: 'accident' });
  expect(status()).toMatch(/^Click a street, and two cars/);
  tell({ on: 'accident', said: 'looks' });
  expect(status()).toBe('Looking for the nearest place with room for that.');
  tell({ on: 'accident', said: 'comes', place: { from, at: [123.2001, 13.6] } });
  expect(status()).toBe('Watch the marked spot. Two cars are about to bump into each other.');
  tell({ on: 'accident', said: 'slow', place: { from, at: [123.2, 13.6005] } });
  expect(status()).toMatch(/^Watch the marked spot, 60 m to the north\. It can take/);
  tell({ on: 'garbage', said: 'comes', place: { from, at: [123.1995, 13.5995] } });
  expect(status()).toMatch(/marked spot, 80 m to the southwest\./);
  tell({ on: 'train', said: 'none' });
  expect(status()).toBe('No railway there. Try closer to the tracks.');
  tell({ on: 'vendor', said: 'comes', place: { from, at: [123.2, 13.6] } });
  expect(status()).toMatch(/^A vendor is on the way to the marked spot\.$/);
  tell({ on: 'vendor', said: 'here', place: { from, at: [123.2, 13.6] } });
  expect(status()).toMatch(/^The vendor is there and calls/);
  tell({ on: 'kites', said: 'storm' });
  expect(status()).toMatch(/^Nobody flies a kite in this weather/);
  tell({ on: 'rain', said: 'full' });
  expect(status()).toMatch(/as many clouds/);
});

it('says how again once what a click called for is there', () => {
  vi.useFakeTimers();
  try {
    show();
    const place = () => ({ from: [123.2, 13.6], at: [123.2, 13.6] }) as const;
    tell({ on: 'accident', said: 'comes', place: place() });
    act(() => void vi.advanceTimersByTime(20_000));
    // Another one.
    tell({ on: 'accident', said: 'comes', place: place() });
    act(() => void vi.advanceTimersByTime(20_000));
    expect(status()).not.toMatch(/^Click a street/);
    act(() => void vi.advanceTimersByTime(6_000));
    expect(status()).toMatch(/^Click a street, and two cars/);
  } finally {
    vi.useRealTimers();
  }
});

it('jumps to when a school lets out, says so, and goes back once it is off', () => {
  useLifeStore.setState({ time: 'night', month: undefined, jump: undefined });
  show();
  tell({ on: 'letout' });
  expect(status()).toMatch(/^Click a school or a church/);
  // Monday, January 4, 2027.
  const moment = { day: 20_822, minutes: 990, month: 1 };
  tell({ on: 'letout', said: 'jump', moment, of: 'school' });
  expect(lifeSettings(useLifeStore.getState())).toMatchObject({ time: 990, day: 20_822, month: 1 });
  expect(status()).toBe('School is out: Monday, January 4, 4:30 PM');
  const place = { from: [123.2, 13.6], at: [123.2, 13.6004] } as const;
  tell({ on: 'letout', said: 'comes', place, of: 'school' });
  expect(status()).toBe('School is out, 40 m to the north: Monday, January 4, 4:30 PM');
  tell({ on: 'letout' });
  expect(status()).toBe('School is out: Monday, January 4, 4:30 PM');
  stop();
  const back = lifeSettings(useLifeStore.getState());
  expect([back.time, back.day, back.month]).toEqual([22 * 60, undefined, undefined]);
});

it('no longer says that school is out where another month was picked before it was', () => {
  useLifeStore.setState({ time: 'night', month: undefined, jump: undefined });
  show();
  const moment = { day: 20_822, minutes: 990, month: 1 };
  tell({ on: 'letout', said: 'jump', moment, of: 'school' });
  act(() => useLifeStore.setState((prefs) => setMoment(prefs, false, { month: 4 })));
  tell({ on: 'letout', said: 'dropped' });
  expect(status()).toMatch(/^Click a school or a church/);
  expect(lifeSettings(useLifeStore.getState())).toMatchObject({ time: 22 * 60, month: 4 });
  // Once they have come out, the hour stays in another month as well.
  tell({ on: 'letout', said: 'jump', moment, of: 'school' });
  act(() => useLifeStore.setState((prefs) => setMoment(prefs, false, { month: 5 })));
  expect(lifeSettings(useLifeStore.getState())).toMatchObject({ time: 990, month: 5 });
});

it('says that the garbage truck is on its way until it is there or gave up', () => {
  vi.useFakeTimers();
  try {
    show();
    const place = () => ({ from: [123.2, 13.6], at: [123.2, 13.6] }) as const;
    for (const [came, line] of [
      ['here', /is there/],
      ['lost', /could not get through/],
    ] as const) {
      tell({ on: 'garbage', said: 'comes', place: place() });
      act(() => void vi.advanceTimersByTime(290_000));
      expect(status()).toMatch(/on its way/);
      tell({ on: 'garbage', said: came, place: place() });
      expect(status()).toMatch(line);
      act(() => void vi.advanceTimersByTime(21_000));
      expect(status()).toMatch(/^Click a street, and the garbage truck/);
    }
  } finally {
    vi.useRealTimers();
  }
});

it('goes back at once from an hour at which nothing came of the click', () => {
  useLifeStore.setState({ time: 'night', month: undefined, jump: undefined });
  show();
  const moment = { minutes: 480 },
    place = { from: [123.2, 13.6], at: [123.2, 13.6] } as const;
  tell({ on: 'kites', said: 'jump', moment });
  // The next click missed, but the one before is still to come true.
  tell({ on: 'kites', said: 'none', waits: true });
  expect(useLifeStore.getState().jump).toEqual(moment);
  tell({ on: 'kites', said: 'none' });
  expect(useLifeStore.getState().jump).toBeUndefined();
  expect(status()).toMatch(/^No open field there/);
  // Not from under those who came for an earlier one.
  tell({ on: 'kites', said: 'jump', moment });
  tell({ on: 'kites', said: 'comes', place });
  tell({ on: 'kites', said: 'none' });
  expect(useLifeStore.getState().jump).toEqual(moment);
  tell({ on: null });
  expect(useLifeStore.getState().jump).toBeUndefined();
});
