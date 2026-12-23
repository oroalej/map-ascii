// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachInput, flicked, HOLD, type Flick, type Grip, type Press } from './input';

type Sent = { x?: number; y?: number; id?: number; type?: string; buttons?: number };
let detach: () => void;
let canvas: HTMLCanvasElement;
let time = 0;
const intents = {
  pan: vi.fn<(dx: number, dy: number) => void>(),
  zoom: vi.fn(),
  hover: vi.fn(),
  tap: vi.fn(),
  flick: vi.fn<(flick: Flick) => void>(),
  press: vi.fn<(point: [number, number], pointerType: string) => Press | undefined>(),
  poking: vi.fn(() => false),
};
const on = { waits: vi.fn(), holds: vi.fn<() => Grip | undefined>(), over: vi.fn() };
const grip = { move: vi.fn(), end: vi.fn() };

/** An event `ms` after the last, as the browser stamps it. */
const send = (
  name: string,
  ms = 0,
  { x = 0, y = 0, id = 1, type = 'touch', buttons }: Sent = {},
) => {
  time += ms;
  vi.advanceTimersByTime(ms);
  const event = new Event(name, { cancelable: true });
  Object.assign(event, { pointerId: id, pointerType: type, button: 0, clientX: x, clientY: y, buttons }); // prettier-ignore
  Object.defineProperty(event, 'timeStamp', { value: time });
  canvas.dispatchEvent(event);
  return event;
};
const panned = () => intents.pan.mock.calls.reduce((sum, [dx]) => sum + dx, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  time = 0;
  intents.press.mockReturnValue(on);
  intents.poking.mockReturnValue(false);
  canvas = document.createElement('canvas');
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = () => false;
  Object.defineProperties(canvas, { clientWidth: { value: 800 }, clientHeight: { value: 400 } });
  detach = attachInput(canvas, intents);
});
afterEach(() => {
  detach();
  vi.useRealTimers();
});

describe('a press that stays put', () => {
  it('is a tap when it is short, and shows nothing', () => {
    send('pointerdown', 0, { x: 30, y: 40 });
    send('pointerup', 120, { x: 30, y: 40 });
    vi.advanceTimersByTime(1000);
    expect(intents.press).toHaveBeenCalledWith([30, 40], 'touch');
    expect(intents.tap).toHaveBeenCalledWith([30, 40], 'touch');
    expect(on.over).toHaveBeenCalledOnce();
    expect([on.waits, on.holds].flatMap(({ mock }) => mock.calls)).toEqual([]);
  });

  it('shows, then takes hold, and lets go without a tap', () => {
    on.holds.mockReturnValue(grip);
    send('pointerdown');
    vi.advanceTimersByTime(HOLD.showMs);
    expect(on.waits).toHaveBeenCalledOnce();
    expect(on.holds).not.toHaveBeenCalled();
    vi.advanceTimersByTime(HOLD.ms - HOLD.showMs);
    expect(on.holds).toHaveBeenCalledOnce();
    time += HOLD.ms;
    send('pointerup', 400);
    expect(grip.end.mock.calls).toEqual([[false]]);
    expect(on.over).not.toHaveBeenCalled();
    expect(intents.tap).not.toHaveBeenCalled();
    expect(intents.flick).not.toHaveBeenCalled();
  });

  it('is nothing when there is nothing to hold', () => {
    send('pointerdown');
    send('pointerup', 700);
    expect(on.holds).toHaveBeenCalledOnce();
    expect(intents.tap).not.toHaveBeenCalled();
  });

  it('is a tap after all when the page was too busy to see it end', () => {
    on.holds.mockReturnValue(grip);
    send('pointerdown');
    vi.advanceTimersByTime(HOLD.ms);
    send('pointerup');
    expect(grip.end.mock.calls).toEqual([[true]]);
    expect(intents.tap).toHaveBeenCalledOnce();
  });

  it.each([
    ['mouse', 4, 6],
    ['touch', 9, 11],
  ])('never holds the map back: with a %s it pans from the first px', (type, within, beyond) => {
    send('pointerdown', 0, { type });
    send('pointermove', 50, { x: within, type });
    expect(panned()).toBe(within);
    expect(on.over).not.toHaveBeenCalled();
    send('pointermove', 50, { x: beyond, type });
    expect(panned()).toBe(beyond);
    expect(on.over).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1000);
    expect(on.waits).not.toHaveBeenCalled();
  });

  it('does not pan for a move that goes nowhere', () => {
    send('pointerdown', 0, { x: 5 });
    send('pointermove', 50, { x: 5 });
    expect(intents.pan).not.toHaveBeenCalled();
  });
});

describe('a hold', () => {
  const hold = (what: Grip, sent: Sent = {}) => {
    on.holds.mockReturnValue(what);
    send('pointerdown', 0, sent);
    send('pointermove', HOLD.ms, sent);
    vi.clearAllMocks();
  };

  it('has the pointer for itself when it carries something', () => {
    hold(grip);
    send('pointermove', 20, { x: 80, y: 10 });
    expect(grip.move).toHaveBeenLastCalledWith([80, 10]);
    expect(intents.pan).not.toHaveBeenCalled();
    send('pointerup', 20, { x: 80, y: 10 });
    expect(grip.end.mock.calls).toEqual([[false]]);
    expect(intents.flick).not.toHaveBeenCalled();
  });

  it('lets go for a drag when it only stays there', () => {
    hold({ end: grip.end });
    send('pointermove', 20, { x: 8 });
    expect([intents.pan, grip.end].flatMap(({ mock }) => mock.calls)).toEqual([]);
    send('pointermove', 20, { x: 20 });
    expect(grip.end.mock.calls).toEqual([[false]]);
    expect(panned()).toBe(12);
    send('pointermove', 20, { x: 30 });
    expect(panned()).toBe(22);
  });

  it.each<[string, () => void]>([
    ['a second finger', () => send('pointerdown', 50, { id: 2, x: 100 })],
    ['the browser', () => send('pointercancel', 50)],
    ['a button let go elsewhere', () => send('pointermove', 50, { type: 'mouse', buttons: 0 })],
    ['Esc', () => canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
    ['the map going away', () => detach()],
  ])('is broken off by %s', (_name, end) => {
    hold(grip);
    end();
    expect(grip.end.mock.calls).toEqual([[true]]);
    send('pointerup', 50);
    expect(grip.end).toHaveBeenCalledOnce();
    expect(intents.tap).not.toHaveBeenCalled();
  });

  it('keeps the menu of the browser away on a touch screen only', () => {
    send('pointerdown');
    expect(send('contextmenu').defaultPrevented).toBe(true);
    send('pointerup');
    send('pointerdown', 0, { type: 'mouse' });
    expect(send('contextmenu').defaultPrevented).toBe(false);
  });
});

describe('a quick drag', () => {
  /** Where it is, `[ms, px]` at a time. */
  const trail = (...steps: [number, number][]) => steps.map(([time, x]) => ({ time, x, y: 0 }));
  it.each([
    ['quick', trail([0, 0], [50, 90], [100, 200], [150, 300]), true],
    ['braking at the end', trail([0, 0], [50, 100], [100, 220], [200, 290], [280, 300]), true],
    ['on a slow machine', trail([0, 0], [100, 150], [200, 300]), true],
    ['at rest before it ends', trail([0, 0], [100, 300], [600, 300]), false],
    ['short', trail([0, 0], [20, 60]), false],
    ['slow', trail([0, 0], [300, 150], [600, 300]), false],
    ['there and back', trail([0, 0], [100, 300], [200, 10]), false],
  ])('%s', (_name, points, is) => {
    expect(!!flicked(points, 400)).toBe(is);
  });

  it('pans the map all the same, and is told when it ends', () => {
    send('pointerdown', 0, { x: 10 });
    for (let x = 40; x <= 250; x += 30) send('pointermove', 16, { x });
    send('pointerup', 8, { x: 250 });
    expect(panned()).toBe(240);
    const [flick] = intents.flick.mock.lastCall!;
    expect(flick).toMatchObject({ from: [10, 0], to: [250, 0] });
    expect(flick.speed).toBeGreaterThan(1.5);
    expect(intents.tap).not.toHaveBeenCalled();
  });

  it('is nothing after a pinch', () => {
    send('pointerdown');
    send('pointerdown', 10, { id: 2, x: 50 });
    send('pointermove', 50, { id: 2, x: 300 });
    send('pointerup', 0, { id: 2, x: 300 });
    send('pointermove', 50, { x: 300 });
    send('pointerup', 0, { x: 300 });
    expect(intents.flick).not.toHaveBeenCalled();
  });
});
