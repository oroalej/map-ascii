import { beforeEach, expect, it, vi } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { skyAnchor, type Meters } from '../life/sky';
import type { CraftType } from '../life/vehicles';
import { patchFrom } from '../touch/testing';
import type { LiveTouch, Pen } from '../touch/touches';
import { metersOf, placeOf } from './below';
import type { SightScene } from './sights';
import { SWELLS, Swells, type SlapHeard } from './swells';

const anchor = skyAnchor([123, 13, 123.2, 13.2]);
const window = { at: [120, 80] as Meters, reach: [36, 22] as Meters };
/** A street from left to right, 10 m wide, with houses along its upper side only. */
const patch = patchFrom(
  Array.from({ length: 60 }, (_, y) => (y >= 15 && y < 25 ? '#' : '.').repeat(90)),
);
const WALL = window.at[1] - 5;

const heard = vi.fn<SlapHeard>();
let swells: Swells;
let time: number;
beforeEach(() => {
  heard.mockClear();
  swells = new Swells({ window, lie: { ...window, patch, serial: 1 } }, heard);
  time = 0;
});
type Mark = { glyph: string; x: number; y: number; color: number };
/** What a touch draws, in m from the anchor. */
const marksOf = (touches: readonly LiveTouch[], layer: LiveTouch['layer']) => {
  const marks: Mark[] = [];
  const [wide, tall] = [0.4, 0.66];
  for (const { draw, age } of touches.filter((touch) => touch.layer === layer))
    draw!({
      ...{ age, wide, tall, night: 0 },
      mark: (glyph, across, down, color) =>
        marks.push({
          glyph,
          x: window.at[0] + across * wide,
          y: window.at[1] + down * tall,
          color,
        }),
    } as Partial<Pen> as Pen);
  return marks;
};
type Drive = { vehicle?: CraftType; pace?: number; depth?: number; more?: Partial<SightScene> };
const middle = placeOf(anchor, window.at);
/** A vehicle that drives to the right for so many s, and what is to be seen in each frame. */
const drive = (
  seconds: number,
  { vehicle = 'jeepney', pace = 3, depth = 0.35, more = {} }: Drive = {},
  look: (touches: readonly LiveTouch[], x: number) => void = () => {},
) => {
  for (let i = 0; i < seconds * 30; i++) {
    time += 1 / 30;
    const x = window.at[0] - 12 + pace * time;
    const at = (by: number) => placeOf(anchor, [x + by, window.at[1]]);
    const [lng, lat] = at(0);
    const agent = { kind: 'vehicle', vehicle, lng, lat, ahead: at(1), flap: 0, inspectionId: 7 };
    const touches = swells.step({
      ...{ now: time * 1000, time, dt: 1 / 30, night: 0, lively: true, storm: true, level: 1 },
      ...{ camera: { lng: middle[0], lat: middle[1], zoom: 20 }, anchor },
      depth: () => depth,
      agents: [agent as VisibleAgent],
      ...more,
    } as SightScene);
    look(touches, x);
  }
};

it('sends a wave to each side, in one line behind the bow', () => {
  let marks: Mark[] = [];
  let bow = 0;
  drive(3, {}, (touches, x) => {
    marks = marksOf(touches, 'flood');
    bow = x + 3.5;
  });
  const lower = marks.filter(({ y }) => y > window.at[1]).sort((a, b) => a.y - b.y);
  expect(lower.length).toBeGreaterThan(8);
  // The farther out, the farther behind; and nowhere a gap in the line.
  for (const [i, { x, y }] of lower.entries()) {
    expect(x).toBeLessThan(bow);
    const next = lower[i + 1];
    if (next) expect(Math.max(Math.abs(next.x - x) / 0.4, Math.abs(next.y - y) / 0.66)).toBeLessThan(2.1); // prettier-ignore
  }
  expect(lower.at(-1)!.x).toBeLessThan(lower[0]!.x - 1);
});

it('slaps against a wall, goes no farther and runs back from there', () => {
  const slaps: Mark[] = [];
  let turned = false;
  drive(6, {}, (touches) => {
    for (const { y } of marksOf(touches, 'flood')) expect(y).toBeGreaterThan(WALL - 0.4);
    slaps.push(...marksOf(touches, 'over'));
    turned ||= slaps.length > 0;
  });
  expect(turned).toBe(true);
  for (const { y } of slaps) expect(Math.abs(y - WALL)).toBeLessThan(2.2);
  // One by one along the wall, as the vehicle goes by.
  const along = slaps.filter(({ glyph }) => glyph === '*').map(({ x }) => x);
  expect(Math.max(...along) - Math.min(...along)).toBeGreaterThan(6);
  expect(heard).toHaveBeenCalled();
  expect(heard.mock.calls.length).toBeLessThanOrEqual(Math.ceil(6 / SWELLS.heard));
  // Somebody minds one of them, and not every one.
  expect(heard.mock.calls.filter(([, , , told]) => told)).toHaveLength(1);
  for (const [, force, fence] of heard.mock.calls) {
    expect(force).toBeGreaterThan(0);
    expect(force).toBeLessThanOrEqual(1);
    expect(fence).toBe(false);
  }
});

it('tells the walls where a wave breaks on them, for as long as its foam lasts', () => {
  drive(6, {}, () => {
    for (const { at, age, force } of swells.slapping) {
      expect(Math.abs(metersOf(anchor, at)[1] - WALL)).toBeLessThan(2);
      expect(age).toBeLessThan(SWELLS.slap);
      expect(age).toBeGreaterThanOrEqual(0);
      expect(force).toBeGreaterThan(0);
    }
  });
  expect(swells.slapping.length).toBeGreaterThan(1);
  swells.clear();
  expect(swells.slapping).toEqual([]);
});

it('comes from what is large and drives through deep water', () => {
  const most = (how: Drive) => {
    swells.clear();
    time = 0;
    let many = 0;
    drive(3, how, (touches) => (many = Math.max(many, marksOf(touches, 'flood').length)));
    return many;
  };
  const jeepney = most({});
  expect(jeepney).toBeGreaterThan(15);
  expect(most({ vehicle: 'motorcycle' })).toBe(0);
  expect(most({ pace: 0.3 })).toBe(0);
  expect(most({ depth: 0.08 })).toBe(0);
  // Nothing of it where the streets are dry, from far out, or on a still map.
  for (const more of [
    { level: 0 },
    { lively: false },
    { camera: { lng: middle[0], lat: middle[1], zoom: 17 } },
  ])
    // prettier-ignore
    expect(most({ more })).toBe(0);
});
