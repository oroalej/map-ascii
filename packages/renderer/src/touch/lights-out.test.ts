import { expect, it, vi } from 'vitest';
import type { Switched } from '../drawings/homes';
import { LIGHTS_OUT, LightsOut } from './lights-out';
import type { Touch } from './touches';

const home = (seed: number, off = true): Switched => ({ at: [123.19 + seed / 1e4, 13.62], off, seed }); // prettier-ignore
/** The view: homes 1 to 9 are in it. */
const bounds = [123.18, 13.61, 123.191, 13.63] as const;
const setUp = () => {
  const bubbles: Touch[] = [],
    click = vi.fn(),
    feel = vi.fn();
  const lights = new LightsOut((bubble) => bubbles.push(bubble), click, feel);
  const tell = (
    now: number,
    switched: readonly Switched[],
    strength = 0,
    televisions: Switched['at'][] = [],
  ) =>
    lights.update({
      now,
      bounds,
      switched,
      televisions,
      swarms: strength ? [{ at: [123.19, 13.62], strength }] : [],
    });
  return { bubbles, click, feel, tell };
};

it('lets the switches be heard, once each, and somebody call out over a home', () => {
  const { bubbles, click, tell } = setUp();
  const first = [home(1)];
  tell(0, first);
  tell(0.1, first);
  expect(click.mock.calls).toEqual([[home(1).at, 1]]);
  expect(bubbles).toHaveLength(1);
  expect(bubbles[0]).toMatchObject({ at: home(1).at, bubble: { mood: 'lightsout' } });
  // A whole street at the same moment is one switch, and nobody else calls out for a while.
  tell(1, [home(2), home(3), home(4)]);
  expect(click).toHaveBeenCalledTimes(2);
  expect(bubbles).toHaveLength(1);
  tell(1 + LIGHTS_OUT.said[1], [home(5)]);
  expect(bubbles).toHaveLength(2);
});

it('has nobody call out from a home out of the view', () => {
  const { bubbles, tell } = setUp();
  tell(0, [home(50)]);
  expect(bubbles).toEqual([]);
  tell(1, [home(51), home(2)]);
  expect(bubbles).toMatchObject([{ at: home(2).at }]);
});

it('says nothing of the lights that go on again, though it lets them be heard', () => {
  const { bubbles, click, tell } = setUp();
  tell(0, [home(1, false)]);
  expect(click).toHaveBeenCalledTimes(1);
  expect(bubbles).toEqual([]);
});

it('has one of those under a lamp with many insects wave them off now and then', () => {
  const { feel, tell } = setUp();
  tell(0, [], 0.1);
  expect(feel).not.toHaveBeenCalled();
  for (let now = 0; now < 60; now += 0.1) tell(now, [], 0.8);
  const { every, reach } = LIGHTS_OUT.street;
  expect(feel.mock.calls.length).toBeGreaterThanOrEqual(Math.floor(60 / every[1]));
  expect(feel.mock.calls.length).toBeLessThanOrEqual(1 + 60 / every[0]);
  expect(feel.mock.calls[0]).toEqual([[123.19, 13.62], ['swarmed'], reach, 1]);
});

it('has whoever goes to bed say so', () => {
  const { bubbles, click, tell } = setUp();
  tell(0, [{ ...home(1), bed: true }]);
  expect(click).toHaveBeenCalledTimes(1);
  expect(bubbles).toMatchObject([{ at: home(1).at, bubble: { mood: 'bedtime' } }]);
});

it('has somebody laugh now and then in front of a television in the view', () => {
  const { bubbles, tell } = setUp();
  tell(0, [], 0, [home(50).at]);
  expect(bubbles).toEqual([]);
  for (let now = 0; now < 60; now += 0.1) tell(now, [], 0, [home(50).at, home(2).at]);
  const { laughs } = LIGHTS_OUT;
  expect(bubbles.length).toBeGreaterThanOrEqual(Math.floor(60 / laughs[1]));
  expect(bubbles.length).toBeLessThanOrEqual(1 + 60 / laughs[0]);
  for (const { at, bubble } of bubbles) {
    expect(at).toEqual(home(2).at);
    expect(bubble?.mood).toBe('laugh');
  }
});
