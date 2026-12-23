import type { PlayKind, PlaySteer } from '@atlas/renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attachPlayKeys } from './play-keys';

const steer = vi.fn<(steer: PlaySteer) => void>();
const act = vi.fn();
const stop = vi.fn();
/** What the map and the page's other shortcuts hear. */
const heard = vi.fn();
let detach: (() => void) | undefined;
const attach = (kind: PlayKind = 'person') => {
  detach?.();
  detach = attachPlayKeys({ kind, steer, act, stop });
};

const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit) => {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
};
const down = (code: string, init: KeyboardEventInit = {}) =>
  key('keydown', { code, key: code === 'Space' ? ' ' : code, ...init });
const up = (code: string, init: KeyboardEventInit = {}) =>
  key('keyup', { code, key: code === 'Space' ? ' ' : code, ...init });
const asked = () => steer.mock.lastCall?.[0];
const still = { x: 0, y: 0, by: 'aim', fast: false };

const focus = (tag: string, attributes: Record<string, string> = {}, parent?: HTMLElement) => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  (parent ?? document.body).append(element);
  element.focus();
  expect(document.activeElement).toBe(element);
  return element;
};

beforeEach(() => {
  vi.clearAllMocks();
  window.addEventListener('keydown', heard);
  attach();
});
afterEach(() => {
  detach?.();
  detach = undefined;
  window.removeEventListener('keydown', heard);
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('goes where the arrows and letters point, no faster on a diagonal, and stops on release', () => {
  const event = down('ArrowUp');
  expect(asked()).toEqual({ ...still, y: 1 });
  expect(event.defaultPrevented).toBe(true);
  expect(heard).not.toHaveBeenCalled();
  down('KeyD');
  expect(asked()!.x).toBeCloseTo(Math.SQRT1_2);
  expect(asked()!.y).toBeCloseTo(Math.SQRT1_2);
  up('ArrowUp');
  expect(asked()).toEqual({ ...still, x: 1 });
  up('KeyD');
  expect(asked()).toEqual(still);
});

it('reads letters by where they are on the keyboard, and arrows by what they mean', () => {
  down('KeyW', { key: 'z' });
  expect(asked()).toEqual({ ...still, y: 1 });
  up('KeyW', { key: 'z' });
  down('Numpad4', { key: 'ArrowLeft' });
  expect(asked()).toEqual({ ...still, x: -1 });
  // The number lock was turned on meanwhile.
  up('Numpad4', { key: '4' });
  expect(asked()).toEqual(still);
  down('Numpad4', { key: '4' });
  expect(asked()).toEqual(still);
});

it('gives a car full gas and a full turn at once', () => {
  attach('car');
  down('ArrowUp');
  down('ArrowLeft');
  expect(asked()).toEqual({ x: -1, y: 1, by: 'wheel', fast: false });
});

it('lets opposite keys cancel out, and two of a way count once', () => {
  down('KeyA');
  down('KeyD');
  expect(asked()).toEqual(still);
  up('KeyA');
  down('ArrowRight');
  up('KeyD');
  expect(asked()).toEqual({ ...still, x: 1 });
  expect(steer).toHaveBeenCalledTimes(3);
});

it('goes faster with either Shift, also when one was let go out of sight', () => {
  down('ShiftLeft', { key: 'Shift', shiftKey: true });
  expect(steer).not.toHaveBeenCalled();
  expect(heard).toHaveBeenCalledOnce();
  down('KeyW', { key: 'W', shiftKey: true });
  expect(asked()).toEqual({ ...still, y: 1, fast: true });
  down('ShiftRight', { key: 'Shift', shiftKey: true });
  up('ShiftLeft', { key: 'Shift', shiftKey: true });
  expect(asked()!.fast).toBe(true);
  up('ShiftRight', { key: 'Shift' });
  expect(asked()).toEqual({ ...still, y: 1 });
  down('ShiftLeft', { key: 'Shift', shiftKey: true });
  expect(asked()!.fast).toBe(true);
  // Its release was never heard, but the next key tells.
  down('KeyD', { key: 'd' });
  expect(asked()!.fast).toBe(false);
});

it('acts once per press of Space and stops on Escape, before anyone else hears of it', () => {
  expect(down('Space').defaultPrevented).toBe(true);
  expect(down('Space', { repeat: true }).defaultPrevented).toBe(true);
  expect(act).toHaveBeenCalledOnce();
  expect(down('Escape').defaultPrevented).toBe(true);
  expect(stop).toHaveBeenCalledOnce();
  expect(heard).not.toHaveBeenCalled();
});

it('leaves other keys and shortcuts alone', () => {
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const)
    expect(down('KeyS', { [modifier]: true }).defaultPrevented).toBe(false);
  expect(down('KeyM').defaultPrevented).toBe(false);
  expect(down('Enter').defaultPrevented).toBe(false);
  expect(heard).toHaveBeenCalledTimes(5);
  expect(steer).not.toHaveBeenCalled();
});

it.each([
  ['input', { type: 'search' }],
  ['select', {}],
  ['textarea', {}],
] as const)('leaves the keys to a focused %s %o', (tag, attributes) => {
  focus(tag, attributes);
  for (const code of ['ArrowUp', 'KeyW', 'Space', 'Escape'])
    expect(down(code).defaultPrevented).toBe(false);
  expect(heard).toHaveBeenCalledTimes(4);
  expect([steer, act, stop].flatMap((fn) => fn.mock.calls)).toEqual([]);
});

it('leaves the keys to a button in a dialog', () => {
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  document.body.append(dialog);
  focus('button', {}, dialog);
  for (const code of ['ArrowRight', 'KeyW', 'Space', 'Escape'])
    expect(down(code).defaultPrevented).toBe(false);
  expect([steer, act, stop].flatMap((fn) => fn.mock.calls)).toEqual([]);
});

it.each([
  ['a chosen radio button', 'input', { type: 'radio', checked: '' }],
  ['a slider', 'input', { type: 'range' }],
  ['a text that scrolls', 'div', { role: 'region', tabindex: '0' }],
] as const)('leaves only the arrows to %s', (_, tag, attributes) => {
  focus(tag, attributes);
  for (const code of ['ArrowUp', 'ArrowLeft']) expect(down(code).defaultPrevented).toBe(false);
  expect(steer).not.toHaveBeenCalled();
  down('KeyW');
  expect(asked()).toEqual({ ...still, y: 1 });
  down('Space');
  expect(act).toHaveBeenCalledOnce();
  down('Escape');
  expect(stop).toHaveBeenCalledOnce();
  expect(heard).toHaveBeenCalledTimes(2);
});

it.each([
  ['button', {}],
  ['input', { type: 'radio' }],
] as const)('leaves Space to a focused %s %o, which it presses', (tag, attributes) => {
  focus(tag, attributes);
  expect(down('Space').defaultPrevented).toBe(false);
  expect(act).not.toHaveBeenCalled();
  down('KeyW');
  expect(asked()).toEqual({ ...still, y: 1 });
});

it('moves with the arrows while a button or a link has the focus', () => {
  focus('button');
  down('ArrowUp');
  expect(asked()).toEqual({ ...still, y: 1 });
  focus('a', { href: '#' });
  down('ArrowRight');
  expect(asked()!.x).toBeGreaterThan(0);
  down('Space');
  expect(act).toHaveBeenCalledOnce();
});

it('lets an open list close with Escape first, and stops on the next press', () => {
  const list = document.createElement('div');
  document.body.append(list);
  const button = focus('button', {}, list);
  list.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
  down('Escape');
  expect(stop).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button);
  // Still the press that closed it.
  down('Escape', { repeat: true });
  expect(stop).not.toHaveBeenCalled();
  down('Escape');
  expect(stop).toHaveBeenCalledOnce();
});

it('hears a key let go after the focus moved to a field', () => {
  down('KeyW');
  focus('input');
  up('KeyW');
  expect(asked()).toEqual(still);
});

it.each([
  ['the window loses the focus', () => window.dispatchEvent(new Event('blur'))],
  ['the page goes away', () => window.dispatchEvent(new Event('pagehide'))],
  [
    'the context menu opens',
    () => document.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })),
  ],
  [
    'the tab is hidden',
    () => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
    },
  ],
  ['Command goes down', () => down('MetaLeft', { key: 'Meta', metaKey: true })],
  ['the visitor stops', () => detach!()],
])('lets go of everything when %s', (_, happens) => {
  down('KeyW', { shiftKey: true });
  happens();
  expect(asked()).toEqual(still);
});

it('takes a repeat of a key from before, but only moves on a new press', () => {
  expect(down('ArrowRight', { repeat: true }).defaultPrevented).toBe(true);
  expect(steer).not.toHaveBeenCalled();
  down('ArrowRight');
  expect(asked()).toEqual({ ...still, x: 1 });
});

it('hears nothing any more once detached', () => {
  detach!();
  for (const code of ['ArrowUp', 'Escape']) expect(down(code).defaultPrevented).toBe(false);
  expect(steer).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
});
