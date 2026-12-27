import { beforeEach, expect, it } from 'vitest';
import { BILLBOARD } from '@atlas/shared';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { FALL } from '../sunlight';
import type { DrawingFrame } from './frame';
import { castPosts, posts } from './pole-shadows';
import { POLE } from '../life/pole-heights';
import { casters } from './shade';

const pole = (lng: number) => ({ kind: 'utility-pole', pole: { at: [lng, 0], normal: [0, 1] } });
const lamp = { kind: 'streetlight', base: [4, 0], tip: [6, 0] };
const fixtures = [pole(0), lamp, { kind: 'signal' }] as unknown as StreetFixture[];
/** A degree is a m here and eight px, and the view 40 m wide. */
const frame = (over: object = {}) =>
  ({
    shown: {},
    fixtures,
    view: { camera: { lng: 123, lat: 13, zoom: 20 }, cellDev: { w: 8, h: 8 } },
    grid: { shiftX: 0, shiftY: 0 },
    placement: { toCell: (lng: number, lat: number) => [lng + 20, 10 - lat] },
    box: [8, 13],
    offset: [0, 0],
    slots: [40, 20],
    metersPerPx: 0.125,
    sun: { azimuth: 270, altitude: 10 },
    daylight: 1,
    focused: false,
    weather: { rain: 0 },
    ...over,
  }) as unknown as DrawingFrame;
const cast = (over: object = {}) => {
  casters.clear();
  castPosts(frame(over));
  return casters.all();
};
beforeEach(() => casters.clear());

it('has a post and what is up on it cast a shadow each', () => {
  const all = cast();
  expect(all).toHaveLength(4);
  const [post, arm, foot, head] = all.map(([x, , , , , , from, to]) => [x, from, to]);
  expect(post).toEqual([20, 0, POLE.top]);
  expect(arm![1]).toBeGreaterThan(8);
  expect(foot![0]).toBe(24);
  expect(head![0]).toBe(26);
  expect(head![1]).toBeCloseTo(POLE.post);
  // One that is gone has none, but a plaza's lantern stands there all the same.
  const gone = { ...lamp, state: LampState.dead };
  expect(cast({ fixtures: [gone] })).toEqual([]);
  expect(cast({ fixtures: [{ ...gone, style: 'lantern' }] })).toHaveLength(2);
  // Worked out once for a list.
  expect(posts(fixtures)).toBe(posts(fixtures));
});

it('casts none on a flat map, without a sun, or from where none would come into the view', () => {
  expect(cast({ shown: undefined })).toEqual([]);
  expect(cast({ sun: null })).toEqual([]);
  const reach = FALL.leaning.ratio * POLE.top;
  const at = (lng: number) => cast({ fixtures: [pole(lng)] });
  expect(at(-20 - reach + 1)).toHaveLength(2);
  expect(at(-20 - reach - 1)).toEqual([]);
});

it('casts the shadow of a billboard as long as it is, from its lower edge up, and of its two posts', () => {
  const board = (lng: number) => ({
    at: [lng, 0],
    along: [1, 0],
    half: 7,
    posts: 5,
    foot: 0,
    low: BILLBOARD.low,
    top: BILLBOARD.top,
  });
  const at = (lng: number) => cast({ fixtures: [], boards: [board(lng)] });
  const [panel, ...feet] = at(0);
  expect([panel![0], panel![2], panel![3]]).toEqual([20, 7, 0]);
  expect(panel!.slice(6, 8)).toEqual([BILLBOARD.low, BILLBOARD.top]);
  expect(feet.map(([x, , , , , , from, to]) => [x, from, to])).toEqual([15, 25].map((x) => [x, 0, BILLBOARD.low])); // prettier-ignore
  const reach = FALL.leaning.ratio * BILLBOARD.top + 7;
  expect(at(-20 - reach + 1)).toHaveLength(3);
  expect(at(-20 - reach - 1)).toEqual([]);
});

it('casts only the posts of an empty frame, up to its top', () => {
  const frame = { at: [0, 0], along: [1, 0], half: 7, posts: 5, foot: 2, low: 6, top: 17, empty: true }; // prettier-ignore
  const shadows = cast({ fixtures: [], boards: [frame] });
  expect(shadows).toHaveLength(2);
  // A flat map has those too, though its poles have none.
  expect(cast({ shown: undefined, boards: [frame] })).toHaveLength(2);
});
