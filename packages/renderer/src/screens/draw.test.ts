import { expect, it } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import { LONE_LAMP, ROW_LAMP } from '../life/config';
import { LAMP_TINTS, LampState } from '../life/lights';
import { STREAK } from '../life/streaks';
import { uniformVectors } from '../shaders/uniforms.test-utils';
import { LIGHT, packLights, signsShow, STRIDE } from './draw';
import { signFragment } from './signs';

/** A degree is a m here, and eight px. */
const frame = (over: object = {}) =>
  ({
    agents: [],
    beams: true,
    fixtures: [],
    screens: [],
    view: { cellDev: { w: 8, h: 8 }, width: 800, height: 400 },
    grid: { shiftX: 0, shiftY: 0 },
    placement: { toCell: (lng: number, lat: number) => [lng + 50, 25 - lat] },
    box: [8, 13],
    metersPerPx: 0.125,
    daylight: 0,
    focused: false,
    weather: { rain: 0, lampDay: 0 },
    ...over,
  }) as unknown as DrawingFrame;
const out = new Float32Array(LIGHT.most * STRIDE);
const red = [1, 0, 0],
  blue = [0, 0, 1];
const screen = { at: [0, 0], way: [0, 1], width: 10, high: 9, columns: [red, red, blue, blue] };
const lamp = (over: object = {}, lng = 0) => ({
  kind: 'streetlight',
  style: 'bulb',
  state: LampState.working,
  seed: 2 << 3,
  base: [lng, 0],
  tip: [lng, 0],
  ...over,
});
const count = (over: object) => packLights(out, frame(over));

it('gives a screen the colors of its two halves, and lights the ground before it', () => {
  expect(count({ screens: [screen] })).toBe(1);
  expect([...out.slice(0, 7)]).toEqual([400, 200, 0, 1, LIGHT.reach, 5, 9]);
  expect([...out.slice(8, 14)]).toEqual([...red, ...blue]);
  // A dark one has no light.
  expect(count({ screens: [{ ...screen, columns: undefined }] })).toBe(0);
});

it('has none by day, from afar, in the legend’s focus, off the screen or on a slow machine', () => {
  const all = { screens: [screen], fixtures: [lamp()] };
  expect(count(all)).toBe(2);
  expect(count({ ...all, weather: { rain: 0, lampDay: 1 } })).toBe(0);
  expect(count({ ...all, metersPerPx: 0.6 })).toBe(0);
  expect(count({ ...all, focused: true })).toBe(0);
  expect(count({ ...all, beams: false })).toBe(0);
  expect(count({ screens: [{ ...screen, at: [200, 0] }], fixtures: [lamp({}, 90)] })).toBe(0);
});

it('lights the ground round a lone lamp that burns, all round and in its own color', () => {
  expect(count({ fixtures: [lamp()] })).toBe(1);
  expect([...out.slice(2, 5)]).toEqual([0, 0, LONE_LAMP.radius]);
  LAMP_TINTS[1]!.forEach((part, i) => expect(out[8 + i]).toBeCloseTo(part));
  expect(count({ fixtures: [lamp({ out: true }), lamp({ state: LampState.dead })] })).toBe(0);
  expect(count({ fixtures: [lamp({ style: 'streetlight' }), lamp({ kind: 'flagpole' })] })).toBe(0);
  // One that comes on, or blinks as it does, lights the ground as far as it has come.
  expect(count({ fixtures: [lamp({ out: true, rising: { pool: 0.5, tint: 1 } })] })).toBe(1);
  expect(out[7]).toBeCloseTo(LONE_LAMP.strength / 2);
  expect(out[9]).toBeCloseTo(LAMP_TINTS[0]![1]!);
  expect(count({ fixtures: [lamp({ rising: { pool: 0, tint: 1 } })] })).toBe(0);
  expect(count({ fixtures: [lamp()], unpowered: () => true })).toBe(0);
});

it('lights a promenade brighter, and leaves the lanterns of a plaza to their own light', () => {
  const lantern = { style: 'lantern' };
  expect(count({ fixtures: [lamp(lantern)] })).toBe(1);
  expect(out[4]).toBe(ROW_LAMP.radius);
  expect(out[7]).toBeCloseTo(ROW_LAMP.strength);
  // Warm, whatever its number.
  STREAK.colors.lamp.forEach((part, i) => expect(out[8 + i]).toBeCloseTo(part));
  expect(count({ fixtures: [lamp({ ...lantern, out: true, rising: { pool: 0.5, tint: 0 } })] })).toBe(1); // prettier-ignore
  expect(out[7]).toBeCloseTo(ROW_LAMP.strength / 2);
  expect(count({ fixtures: [lamp({ ...lantern, site: true })] })).toBe(0);
});

it('keeps to the nearest where there are too many', () => {
  const fixtures = Array.from({ length: 100 }, (_, i) => lamp({}, i / 2 - 20));
  expect(count({ fixtures })).toBe(LIGHT.most);
  for (let i = 0; i < LIGHT.most; i++) expect(Math.abs(out[i * STRIDE]! - 400)).toBeLessThan(100);
});

it('has the light of shop signs only by night, close up, on a map that leans', () => {
  const walls = (count: number) => ({ tiles: [{ mesh: { walls: { count, shops: count > 1 } } }] });
  const shows = (over: object = {}) =>
    signsShow(frame({ shown: {}, metersPerPx: 0.05, layers: walls(3), ...over }));
  expect(shows()).toBe(1);
  expect(shows({ shown: undefined })).toBe(0);
  expect(shows({ weather: { rain: 0, lampDay: 1 } })).toBe(0);
  expect(shows({ metersPerPx: 0.2 })).toBe(0);
  expect(shows({ focused: true })).toBe(0);
  expect(shows({ beams: false })).toBe(0);
  expect(shows({ past: true })).toBe(0);
  expect(shows({ layers: walls(1) })).toBe(0);
  expect(uniformVectors(signFragment())).toBeLessThanOrEqual(224);
});
