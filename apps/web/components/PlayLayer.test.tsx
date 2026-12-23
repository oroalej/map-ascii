import type { PlayKind } from '@atlas/renderer';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SMALL_SCREEN, TOUCH_SCREEN } from '@/lib/screen';
import { useMenuStore } from '@/state/menu';
import { usePlayStore } from '@/state/play';
import { initialAtlasState, useAtlasStore } from '@/state/store';
import { timelineControls } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { PlayLayer } from './PlayLayer';

const play = vi.hoisted(() => ({ act: vi.fn(), stop: vi.fn(), steer: vi.fn() }));
vi.mock('@/state/usePlay', () => ({ usePlay: () => ({ ...usePlayStore(), ...play }) }));

/** The pad's box: its middle is at 60, 660. */
const PAD = { left: 0, right: 120, top: 600, bottom: 720, width: 120, height: 120 };

let container: HTMLDivElement, map: HTMLCanvasElement, root: Root;
let media: { small: boolean; touch: boolean };
const capture = vi.fn();

const mount = (kind: PlayKind, on: Partial<typeof media> = {}) => {
  Object.assign(media, on);
  act(() => {
    usePlayStore.setState({ kind, perched: false });
    root.render(<PlayLayer />);
  });
};
const status = () => container.querySelector('[role=status]')?.textContent;
const buttons = () => [...container.querySelectorAll('button')];
const names = () => buttons().map((button) => button.textContent);
const button = (name: string) => buttons().find((b) => b.textContent === name)!;
const pad = () => container.querySelector<HTMLElement>('[role=group]')!;

const pointer = (target: Element, type: string, at: { x?: number; y?: number; id?: number } = {}) =>
  act(() => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: at.x ?? 0,
      clientY: at.y ?? 0,
    });
    Object.defineProperty(event, 'pointerId', { value: at.id ?? 1 });
    target.dispatchEvent(event);
  });

beforeEach(() => {
  media = { small: false, touch: false };
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === SMALL_SCREEN ? media.small : query === TOUCH_SCREEN && media.touch,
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
  HTMLElement.prototype.setPointerCapture = capture;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(PAD as DOMRect);
  play.stop.mockImplementation(() => usePlayStore.setState({ kind: null, perched: false }));
  useAtlasStore.setState({ ...initialAtlasState(), camera: { lng: 0, lat: 0, zoom: 20 } });
  useUiStore.setState({ factsVisible: false, following: null });
  useMenuStore.setState({ open: true });
  map = document.body.appendChild(document.createElement('canvas'));
  map.tabIndex = 0;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  usePlayStore.setState({ kind: null, perched: false });
  useAtlasStore.setState(initialAtlasState());
  useUiStore.setState({ factsVisible: false, following: null });
  useMenuStore.setState({ open: null });
  Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('says who the visitor is, the keys, and what else they can do', () => {
  mount('person');
  expect(status()).toBe('You are walking');
  expect(container.textContent).toContain('up to walk, down to step back');
  expect(names()).toEqual(['Wave', 'Stop']);
  expect(pad()).toBeNull();
  expect(useMenuStore.getState().open).toBe(true);
  act(() => usePlayStore.setState({ kind: 'car' }));
  expect(status()).toBe('You are driving');
  // Its keys are pedals and a wheel.
  expect(container.textContent).toContain('up for gas, down to brake and reverse');
  expect(names()).toEqual(['Honk', 'Stop']);
  act(() => usePlayStore.setState({ kind: 'bird' }));
  expect(status()).toBe('You are flying');
  expect(names()).toEqual(['Land', 'Stop']);
  act(() => usePlayStore.setState({ perched: true }));
  expect(status()).toBe('You are sitting');
  expect(names()).toEqual(['Take off', 'Stop']);
  for (const { title } of buttons()) expect(title).not.toBe('');
});

it('says it once, however often it is drawn', async () => {
  mount('person');
  const said = vi.fn();
  const observer = new MutationObserver(said);
  observer.observe(container.querySelector('[role=status]')!, {
    childList: true,
    characterData: true,
    subtree: true,
  });
  await act(async () => {
    root.render(<PlayLayer />);
    useAtlasStore.setState({ camera: { lng: 1, lat: 1, zoom: 20 } });
    await Promise.resolve();
  });
  expect(said).not.toHaveBeenCalled();
  observer.disconnect();
});

it('keeps the menu from the pad, also once the timeline closes', () => {
  media.touch = true;
  useAtlasStore.setState({ timelineOpen: true });
  mount('person');
  expect(useMenuStore.getState().open).toBe(false);
  act(() => timelineControls.close());
  expect(useMenuStore.getState().open).toBe(false);
});

it('stops with the focus back on the map, also from the keyboard', () => {
  mount('person');
  const stop = button('Stop');
  expect(stop.title).toContain('Esc');
  act(() => stop.click());
  expect(play.stop).toHaveBeenCalledOnce();
  expect(container.textContent).toBe('');
  expect(document.activeElement).toBe(map);

  mount('car');
  act(() => button('Honk').focus());
  act(() => usePlayStore.setState({ kind: null }));
  expect(document.activeElement).toBe(map);
});

it('acts once for a press, a second finger that makes no click, and a key', () => {
  mount('car', { touch: true });
  const honk = button('Honk');
  pointer(honk, 'pointerdown', { id: 2 });
  expect(play.act).toHaveBeenCalledTimes(1);
  act(() => void honk.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
  expect(play.act).toHaveBeenCalledTimes(1);
  act(() => honk.click());
  expect(play.act).toHaveBeenCalledTimes(2);
});

it('has a pad instead of keys on touch, with the menu out of its way', () => {
  mount('bird', { touch: true });
  expect(pad().getAttribute('aria-label')).toContain('fly');
  expect(container.textContent).not.toContain('WASD');
  expect(names()).toEqual(['Land', 'Stop']);
  expect(useMenuStore.getState().open).toBe(false);
});

it('steers with one thumb on the pad, faster at its rim, until it lets go', () => {
  mount('person', { touch: true });
  expect(play.steer).not.toHaveBeenCalled();
  pointer(pad(), 'pointermove', { x: 100, y: 660 });
  expect(play.steer).not.toHaveBeenCalled();

  pointer(pad(), 'pointerdown', { x: 62, y: 661 });
  expect(capture).toHaveBeenCalledWith(1);
  expect(play.steer).toHaveBeenLastCalledWith(null);
  pointer(pad(), 'pointermove', { x: 90, y: 630 });
  const { x, y, by, fast } = play.steer.mock.lastCall![0] as Record<string, number>;
  expect([x! > 0.5, x!.toFixed(3), by, fast]).toEqual([true, y!.toFixed(3), 'wheel', false]);
  expect(pad().style.getPropertyValue('--x')).toBe(String(x));

  // Another finger changes nothing, and lets go of nothing.
  const calls = play.steer.mock.calls.length;
  for (const type of ['pointerdown', 'pointermove', 'pointerup'])
    pointer(pad(), type, { x: 0, y: 660, id: 2 });
  expect(play.steer).toHaveBeenCalledTimes(calls);

  // Out past the rim.
  pointer(pad(), 'pointermove', { x: 60, y: 400 });
  expect(play.steer).toHaveBeenLastCalledWith({ x: 0, y: 1, by: 'wheel', fast: true });
  expect(pad().hasAttribute('data-fast')).toBe(true);
  pointer(pad(), 'pointerup');
  expect(play.steer).toHaveBeenLastCalledWith(null);
  expect(pad().hasAttribute('data-fast')).toBe(false);
  expect(pad().style.getPropertyValue('--y')).toBe('0');
});

it('tells a car where to go with the pad, and turns the others', () => {
  for (const [kind, by] of [
    ['person', 'wheel'],
    ['car', 'aim'],
    ['bird', 'wheel'],
  ] as const) {
    mount(kind, { touch: true });
    pointer(pad(), 'pointerdown', { x: 120, y: 660 });
    expect(play.steer).toHaveBeenLastCalledWith({ x: 1, y: 0, by, fast: true });
    pointer(pad(), 'pointerup');
  }
});

it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('lets go once at %s', (type) => {
  mount('car', { touch: true });
  pointer(pad(), 'pointerdown', { x: 120, y: 660 });
  play.steer.mockClear();
  pointer(pad(), type);
  pointer(pad(), 'lostpointercapture');
  expect(play.steer.mock.calls).toEqual([[null]]);
});

it('makes way for the facts sheet on phones, letting go of the pad', () => {
  mount('person', { touch: true, small: true });
  pointer(pad(), 'pointerdown', { x: 120, y: 660 });
  play.steer.mockClear();
  act(() => useUiStore.setState({ factsVisible: true }));
  expect(container.textContent).toBe('');
  expect(play.steer.mock.calls).toEqual([[null]]);
  act(() => useUiStore.setState({ factsVisible: false }));
  expect(status()).toBe('You are walking');
});

it('waits for the map, takes the place of a lost ride, and lifts clear of the HUD', () => {
  useAtlasStore.setState({ camera: null });
  useUiStore.setState({ following: { label: 'Bus (simulated)', lost: true } });
  mount('person');
  expect(container.textContent).toBe('');
  expect(useUiStore.getState().following).toBeNull();
  const hud = document.body.appendChild(document.createElement('div'));
  hud.setAttribute('data-follow-obstacle', '');
  act(() => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 20 } }));
  // Both are where the mock says: from the bottom of one to the top of the other, and a gap.
  const layer = container.firstElementChild as HTMLElement;
  expect(layer.style.getPropertyValue('--follow-lift')).toBe('128px');
});
