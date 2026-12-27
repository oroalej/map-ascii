// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { attachInput } from './input';

it('distinguishes new mouse hover and leave from a press clearing hover, retaining taps', () => {
  const canvas = document.createElement('canvas');
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = () => true;
  canvas.releasePointerCapture = vi.fn();
  const intents = {
    pan: vi.fn(),
    zoom: vi.fn(),
    hover: vi.fn(),
    tap: vi.fn(),
    pointerActivity: vi.fn(),
  };
  const detach = attachInput(canvas, intents);
  const send = (type: string, pointerType = 'mouse') => {
    const event = new Event(type);
    Object.assign(event, { pointerId: 1, pointerType, button: 0, clientX: 5, clientY: 6 });
    canvas.dispatchEvent(event);
  };
  send('pointermove');
  expect(intents.pointerActivity).toHaveBeenLastCalledWith(false);
  send('pointerdown');
  expect(intents.hover).toHaveBeenLastCalledWith(null);
  expect(intents.pointerActivity).toHaveBeenCalledTimes(1);
  send('pointerup');
  expect(intents.tap).toHaveBeenCalledWith([5, 6], 'mouse', expect.any(Number));
  send('pointerleave');
  expect(intents.pointerActivity).toHaveBeenLastCalledWith(true);
  send('pointermove', 'touch');
  expect(intents.pointerActivity).toHaveBeenCalledTimes(2);
  detach();
});

it('knows where the mouse is while it drags too, until it leaves or a finger comes', () => {
  const canvas = document.createElement('canvas');
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = () => false;
  const mouse = vi.fn();
  const detach = attachInput(canvas, {
    ...{ pan: vi.fn(), zoom: vi.fn(), hover: vi.fn(), tap: vi.fn() },
    mouse,
  });
  const send = (type: string, clientX: number, pointerType = 'mouse', pointerId = 1) => {
    const event = new Event(type);
    Object.assign(event, { pointerId, pointerType, button: 0, clientX, clientY: 6 });
    canvas.dispatchEvent(event);
    return mouse.mock.lastCall?.[0] as unknown;
  };
  expect(send('pointermove', 5)).toEqual([5, 6]);
  expect(send('pointerdown', 5)).toEqual([5, 6]);
  expect(send('pointermove', 40)).toEqual([40, 6]);
  send('pointerup', 40);
  expect(send('pointerleave', 40)).toBeNull();
  send('pointermove', 7);
  expect(send('pointerdown', 90, 'touch', 2)).toBeNull();
  // A finger carries no light.
  expect(send('pointermove', 99, 'touch', 2)).toBeNull();
  detach();
});

it('tells the pan of a pinch from a drag', () => {
  const canvas = document.createElement('canvas');
  canvas.setPointerCapture = vi.fn();
  const pan = vi.fn();
  const zoom = vi.fn();
  const detach = attachInput(canvas, { pan, zoom, hover: vi.fn(), tap: vi.fn() });
  const send = (type: string, pointerId: number, clientX: number) => {
    const event = new Event(type);
    Object.assign(event, { pointerId, pointerType: 'touch', button: 0, clientX, clientY: 0 });
    canvas.dispatchEvent(event);
  };
  send('pointerdown', 1, 0);
  send('pointermove', 1, 10);
  expect(pan).toHaveBeenLastCalledWith(10, 0, false);
  send('pointerdown', 2, 100);
  send('pointermove', 2, 120);
  expect(pan).toHaveBeenLastCalledWith(10, 0, true);
  expect(zoom).toHaveBeenCalledOnce();
  detach();
});

it('zooms in on a quick second tap, unless it pokes someone again', () => {
  const canvas = document.createElement('canvas');
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = () => false;
  const poking = vi.fn(() => false);
  const intents = { pan: vi.fn(), zoom: vi.fn(), hover: vi.fn(), tap: vi.fn(), poking };
  const detach = attachInput(canvas, intents);
  const twice = () => {
    for (let i = 0; i < 2; i++)
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new Event(type);
        Object.assign(event, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 5, clientY: 6 }); // prettier-ignore
        canvas.dispatchEvent(event);
      }
  };
  twice();
  expect([intents.tap.mock.calls.length, intents.zoom.mock.calls.length]).toEqual([1, 1]);
  expect(poking).toHaveBeenCalledWith([5, 6], 'touch');
  poking.mockReturnValue(true);
  twice();
  expect([intents.tap.mock.calls.length, intents.zoom.mock.calls.length]).toEqual([3, 1]);
  detach();
});
