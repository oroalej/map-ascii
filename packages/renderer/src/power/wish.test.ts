import { describe, expect, it, vi } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { place, type Meters } from './testing/streets';
import { beginsAt, type Wish, type WishScene } from './wish';

/** A junction with a light on each of two corners, 8 m from its middle. */
const junction = (east: number, south: number, seed = 1) =>
  [-8, 8].map((off) => ({ kind: 'signal', base: place([east + off, south + off]), seed, group: 'a', midBlock: false }) as unknown as StreetFixture); // prettier-ignore
const lamp = (east: number, south: number, state: LampState = LampState.working) =>
  ({
    kind: 'streetlight',
    base: place([east, south]),
    roadCenter: place([east, south + 4]),
    state,
  }) as unknown as StreetFixture;
const [half, tall] = [120, 70];
/** A view of 240 by 140 m, wherever its middle is. */
const view = ([east, south]: Meters = [0, 0], more: Partial<WishScene> = {}) => {
  const [lng, lat] = place([east, south]);
  const [west, bottom] = place([east - half, south + tall]);
  const [right, north] = place([east + half, south - tall]);
  return {
    now: 1000,
    camera: { lng, lat, zoom: 18.8 },
    bounds: [west, bottom, right, north],
    fixtures: [],
    placed: [],
    ...more,
    fly: vi.fn<WishScene['fly']>(),
  } satisfies WishScene;
};
const close = (at: readonly [number, number] | undefined, to: Meters) =>
  place(to).forEach((axis, i) => expect(at?.[i]).toBeCloseTo(axis, 7));

describe('a brownout that is asked for', () => {
  it('begins at the traffic light nearest to the middle, where it is well in view', () => {
    const scene = view([0, 0], {
      fixtures: [...junction(40, 0, 2), ...junction(-35, 10), lamp(1, 1)],
    });
    const mains = beginsAt({}, scene)!;
    // The corner that is nearer to the middle.
    close(mains.base, [-27, 18]);
    close(mains.roadCenter, [-35, 10]);
    expect(scene.fly).not.toHaveBeenCalled();
  });

  it.each<[string, from: Meters, zoom: number, light: Meters]>([
    ['at the edge of the view', [0, 0], 18.8, [-100, 0]],
    ['too far out to see', [0, 0], 17, [20, 0]],
    ['too far away to be loaded', [2000, 0], 18.8, [-300, 0]],
  ])('is flown to first %s', (_where, from, zoom, light) => {
    const wish: Wish = {};
    const fixtures = junction(...light);
    const loaded = Math.abs(from[0] - light[0]) < 400;
    const there = view(from, { fixtures: loaded ? fixtures : [], placed: [place([-9000, 0]), place(light)] }); // prettier-ignore
    there.camera.zoom = zoom;
    expect(beginsAt(wish, there)).toBeUndefined();
    const [[to]] = there.fly.mock.calls as [[WishScene['camera']]];
    close([to.lng, to.lat], light);
    expect(to.zoom).toBeCloseTo(18.8);
    // Its streets come a moment after the camera.
    const arrived = view(light);
    expect(beginsAt(wish, arrived)).toBeUndefined();
    expect(beginsAt(wish, { ...arrived, now: 3000, fixtures: [lamp(...light)] })).toBeUndefined();
    const mains = beginsAt(wish, { ...arrived, now: 4000, fixtures });
    close(mains?.roadCenter, light);
    expect(arrived.fly).not.toHaveBeenCalled();
  });

  it('comes to nothing where the visitor has gone elsewhere meanwhile', () => {
    const wish: Wish = {};
    beginsAt(wish, view([0, 0], { placed: [place([900, 0])] }));
    expect(beginsAt(wish, view([600, 0]))).toBeNull();
  });

  it('takes the block at a streetlight where the light never shows', () => {
    const wish: Wish = {};
    beginsAt(wish, view([0, 0], { placed: [place([900, 0])] }));
    const fixtures = [lamp(890, 3, LampState.dead), lamp(925, 0), lamp(960, 0)];
    const at = (now: number, more = {}) =>
      beginsAt(wish, view([900, 0], { now, fixtures, ...more }));
    expect([at(1000), at(6900)]).toEqual([undefined, undefined]);
    close(at(7000)?.base, [925, 0]);
    close(at(7000, { fixtures: [] })?.base, [900, 0]);
  });

  it('takes the block in the middle in a city without a traffic light', () => {
    const near = view([0, 0], { fixtures: [lamp(60, 0), lamp(20, 5)] });
    close(beginsAt({}, near)?.base, [20, 5]);
    close(beginsAt({}, view())?.base, [0, 0]);
    expect(near.fly).not.toHaveBeenCalled();
    // From far out nobody would see which.
    const wish: Wish = {};
    const far = view([0, 0], { camera: { ...near.camera, zoom: 13 } });
    expect(beginsAt(wish, far)).toBeUndefined();
    expect(far.fly).toHaveBeenCalledExactlyOnceWith(near.camera);
    expect(beginsAt(wish, view())).toBeUndefined();
    close(beginsAt(wish, near)?.base, [20, 5]);
    // One whose lights only the tiles know has them by then.
    close(beginsAt(wish, view([0, 0], { fixtures: [lamp(1, 0), ...junction(30, 0)] }))?.base, [22, -8]); // prettier-ignore
  });
});
