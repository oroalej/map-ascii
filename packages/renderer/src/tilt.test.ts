import { describe, expect, it, vi } from 'vitest';
import type { PickGrid } from './drawings/frame';
import type { GL } from './gpu';
import type { Programs } from './gpu-context';
import type { View } from './grid';
import type { Readback } from './readback';
import { HIGH, Shown, SHOWN } from './shaders/tilt';
import { growthAt, liftOf, raisedOf, seenAt, TILT, tiltOf, type Tilt } from './tilt';
import { downTo, Low } from './shaders/drawings/low';
import { TiltRead } from './tilt-read';

const texture = vi.hoisted(() => ({ framebuffer: {}, there: true }));
vi.mock('./drawings/tilt', () => ({ shownOf: () => (texture.there ? texture : undefined) }));

const view = {
  camera: { lng: 0, lat: 0, zoom: 19 },
  dpr: 2,
  width: 1600,
  height: 900,
} as unknown as View;

describe('the tilt of a view', () => {
  it('is none at 0, nor where houses are only blocks', () => {
    expect(tiltOf(0, view)).toBeUndefined();
    expect(tiltOf(30, { ...view, camera: { ...view.camera, zoom: 14 } })).toBeUndefined();
    expect(tiltOf(30, view)!.each).toBeGreaterThan(tiltOf(15, view)!.each);
  });

  it('moves a roof outward, more with its height and with how far out it stands', () => {
    const tilt = tiltOf(30, view)!;
    expect(tilt.middle).toEqual([800, 450]);
    expect(liftOf(tilt, [800, 450], 30).map(Math.abs)).toEqual([0, 0]);
    const [x, y] = liftOf(tilt, [1200, 250], 10);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeLessThan(0);
    expect(liftOf(tilt, [1600, 250], 10)[0]).toBeGreaterThan(x);
    expect(liftOf(tilt, [1200, 250], 20)[0]).toBeGreaterThan(x);
    const out = TILT.most / (1 - TILT.most);
    expect(liftOf({ ...tilt, each: 1 }, [1200, 450], 40)[0]).toBeCloseTo(400 * out);
    // All of what is up there is that much larger, too: it goes out from the middle in proportion.
    expect(growthAt(tilt, 10)).toBeCloseTo((400 + x) / 400);
    expect([growthAt(tilt, 0), growthAt({ ...tilt, each: 1 }, 40)]).toEqual([1, 1 + out]);
    expect(seenAt(tilt, [1200, 250], 10)).toEqual([1200 + x, 250 + y]);
    for (const flat of [seenAt(undefined, [1200, 250], 10), seenAt(tilt, [1200, 250])])
      expect(flat).toEqual([1200, 250]);
  });

  it('counts a house as higher than it is, a tower less so, and none as lower than a lower one', () => {
    // Room for a door and a window on a house of 4 m, and no tower across the block behind it.
    expect(raisedOf(4)).toBeGreaterThan(12);
    expect(raisedOf(30)).toBeLessThan(60);
    const heights = Array.from({ length: 60 }, (_, i) => raisedOf(i / 2));
    expect(heights[0]).toBe(0);
    heights.slice(1).forEach((of, i) => expect(of).toBeGreaterThan(heights[i]!));
    expect(raisedOf(200)).toBe(raisedOf(TILT.tallest));
    // They fit in a byte of the picture of what each character shows, and a tree's too.
    for (const most of [raisedOf(TILT.tallest), TILT.relief * TILT.tallest])
      expect(most * HIGH).toBeLessThan(255);
  });

  it('comes back from where a roof is seen to where it stands, by as many characters', () => {
    const tilt = tiltOf(30, view)!;
    const box = [14, 25];
    for (const height of [1, 3, 6.5, 14, 33, 60])
      for (let x = 7; x < 1600; x += 61)
        for (let y = 11; y < 900; y += 47) {
          const raised = raisedOf(height);
          const by = liftOf(tilt, [x, y], raised).map((at, i) => Math.floor(at / box[i]! + 0.5));
          // As shaders/tilt.ts `riseAt` does.
          const lean = Math.min(tilt.each * raised, TILT.most);
          const back = [x, y].map((at, i) => {
            const seen = at + by[i]! * box[i]!;
            return Math.floor(((seen - tilt.middle[i]!) * lean) / box[i]! + 0.5);
          });
          expect(back).toEqual(by);
        }
  });
});

describe('what is seen where buildings lean', () => {
  const tilt: Tilt = { middle: [40, 40], each: 0.01 };
  const near = { camera: { lng: 0, lat: 0, zoom: 19 }, dpr: 2 } as unknown as View;
  /** Characters of 10 by 20 canvas px, 8 across and 4 down. */
  const grid = (base = [100, 200], offset = [4, 6]) =>
    ({ box: [10, 20], slots: [8, 4], base, offset }) as unknown as PickGrid;
  /** A roof 2 characters to the right of where it stands and 1 above it, a wall, and leaves. */
  const picture = () => {
    const texels = new Uint8Array(8 * 4 * 4).fill(128).map((of, i) => (i % 4 < 2 ? of : 0));
    texels.set([130, 127, 10 * HIGH, Shown.roof], (1 * 8 + 5) * 4);
    texels.set([129, 128, 3 * HIGH, Shown.wall | (9 << 2)], (1 * 8 + 4) * 4);
    texels.set([128, 129, 3 * HIGH, SHOWN.leaves], 0);
    return texels;
  };
  type Request = Parameters<Readback['request']>;
  const reader = () => {
    const asked: Request[] = [];
    const seen = new TiltRead();
    const read = (now: number) =>
      seen.read({ COLOR_ATTACHMENT0: 7 } as unknown as GL, {} as Programs, { request: (...to) => void asked.push(to) }, now); // prettier-ignore
    const answer = (texels?: Uint8Array) => {
      const [, , , done, retired] = asked.shift()!;
      if (texels) done(texels);
      retired!();
    };
    return { seen, asked, read, answer };
  };
  /** The middle of a character, CSS px. */
  const px = (col: number, row: number) => [(col * 10 + 1) / 2, (row * 20 + 4) / 2] as const;

  it('gives the place on a river under the streets, and on its banks, that is seen there', () => {
    const { seen, read, answer } = reader();
    const texels = picture();
    texels[(2 * 8 + 6) * 4 + 3] = Low.water << 2;
    texels[(2 * 8 + 7) * 4 + 3] = Low.bank << 2;
    seen.drew({} as Programs, grid(), near, tilt, 1, 14);
    read(0);
    answer(texels);
    const at = px(6, 2);
    const water = seen.at(at)!;
    expect(water).toMatchObject({ built: false, leaves: false, thing: false, high: -14 });
    // The lens goes by canvas px: its middle is 20 CSS px from the corner.
    expect(water.foot[0] - at[0]).toBeCloseTo((at[0] - 20) * 0.14);
    expect(seen.at(px(7, 2))!.high).toBeGreaterThan(-2);
    // Whoever is pointed at is there on the water, and nobody on the bank's face or off the river.
    const places = [at, px(7, 2), px(2, 2), px(5, 1)].map((point) => seen.river!(point));
    expect(places).toEqual([water.foot, null, undefined, undefined]);
    // A river that rises is another picture.
    const asked = vi.fn();
    seen.drew({} as Programs, grid(), near, tilt, 1, 13);
    seen.read({} as GL, {} as Programs, { request: asked }, 1000);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('gives the place a roof or a wall stands on, and the point itself on the ground', () => {
    const { seen, asked, read, answer } = reader();
    expect(seen.hidden).toBeUndefined();
    seen.drew({} as Programs, grid(), near, tilt, 1);
    read(0);
    expect(asked[0]!.slice(0, 3)).toEqual([
      texture.framebuffer,
      7,
      { x: 0, y: 0, width: 8, height: 4 },
    ]);
    expect(seen.at(px(5, 1))).toBeUndefined();
    answer(picture());
    expect(seen.at(px(5, 1))).toEqual({
      built: true,
      thing: false,
      leaves: false,
      foot: px(3, 2),
      high: 10,
    });
    expect(seen.at(px(4, 1))).toEqual({
      built: true,
      thing: false,
      leaves: false,
      foot: px(3, 1),
      high: 3,
    });
    const open = [px(2, 2)[0] + 0.7, px(2, 2)[1] - 2] as const;
    expect(seen.at(open)).toMatchObject({ foot: open, high: 0 });
    expect(seen.at([500, 10])).toBeUndefined();
    // A crown stands where its trunk does.
    expect(seen.at(px(0, 0))).toEqual({
      built: false,
      thing: false,
      leaves: true,
      foot: px(0, -1),
      high: 3,
    });
    const hides = (high?: number) =>
      [px(5, 1), px(4, 1), px(0, 0), open].map((point) => seen.hidden!(point, high));
    expect(hides()).toEqual([true, true, true, false]);
    // Whoever is seen higher up than a wall's own part is in front of it.
    expect(hides(5)).toEqual([true, false, true, false]);
  });

  it('knows what else stands from a building, and hides nobody behind it', () => {
    const { seen, read, answer } = reader();
    seen.drew({} as Programs, grid(), near, tilt, 1);
    read(0);
    const texels = picture();
    texels[(1 * 8 + 5) * 4 + 3] = Shown.thing;
    answer(texels);
    expect(seen.at(px(5, 1))).toEqual({ built: false, thing: true, leaves: false, foot: px(3, 2), high: 10 }); // prettier-ignore
    expect(seen.hidden!(px(5, 1))).toBe(false);
  });

  it('finds a roof where a pan has moved it before the next read', () => {
    const { seen, asked, read, answer } = reader();
    seen.drew({} as Programs, grid(), near, tilt, 1);
    read(0);
    answer(picture());
    // Two characters and 3 px to the right.
    seen.drew({} as Programs, grid([102, 200], [7, 6]), near, tilt, 1);
    expect(seen.at([px(3, 1)[0] - 1.5, px(3, 1)[1]])).toMatchObject({ built: true });
    expect(seen.at(px(5, 1))).toMatchObject({ built: false });
    // Past its edge nothing is known.
    expect(seen.at(px(7, 1))).toBeUndefined();
    read(100);
    expect(asked).toHaveLength(0);
    read(250);
    expect(asked).toHaveLength(1);
    // The characters of another zoom are other places.
    seen.drew({} as Programs, grid(), { ...near, camera: { ...near.camera, zoom: 18.9 } }, tilt, 1);
    expect(seen.at(px(5, 1))).toBeUndefined();
    expect(seen.hidden).toBeUndefined();
    // Not while it still goes on, but as soon as it rests.
    read(260);
    expect(asked).toHaveLength(1);
    seen.drew({} as Programs, grid(), { ...near, camera: { ...near.camera, zoom: 18.9 } }, tilt, 1);
    read(270);
    expect(asked).toHaveLength(2);
  });

  it('reads again after a change or a dropped read, and otherwise not', () => {
    const { seen, asked, read, answer } = reader();
    texture.there = false;
    seen.drew({} as Programs, grid(), near, tilt, 1);
    read(0);
    expect(asked).toHaveLength(0);
    texture.there = true;
    read(0);
    answer();
    read(300);
    expect(seen.copies).toBe(0);
    answer(picture());
    expect(seen.copies).toBe(1);
    seen.drew({} as Programs, grid(), near, tilt, 1);
    read(600);
    expect(asked).toHaveLength(0);
    seen.drew({} as Programs, grid(), near, tilt, 2);
    read(900);
    expect(asked).toHaveLength(1);
  });

  it('moves the names of buildings only, and only once the map is drawn leaning', () => {
    const { seen } = reader();
    const of: Record<number, object> = {
      1: { class: 'building_commercial', height: 9 },
      2: { class: 'building' },
      3: { class: 'park', height: 9 },
    };
    const lift = () => seen.nameLift(tilt, (id) => of[id] as never);
    texture.there = false;
    seen.drew({} as Programs, grid(), near, tilt, 1);
    expect(lift()).toBeUndefined();
    texture.there = true;
    seen.drew({} as Programs, grid(), near, tilt, 1);
    expect([1, 2, 3, 4].map((id) => lift()!(id, [90, 40]))).toEqual([
      liftOf(tilt, [90, 40], raisedOf(9)),
      ...[undefined, undefined, undefined],
    ]);
    expect(seen.nameLift(undefined, () => undefined)).toBeUndefined();
  });

  it('knows nothing once nothing leans, whatever still arrives', () => {
    const { seen, asked, read, answer } = reader();
    seen.drew({} as Programs, grid(), near, tilt, 1);
    read(0);
    seen.drew({} as Programs, grid(), near, undefined, 1);
    answer(picture());
    expect(seen.at(px(5, 1))).toBeUndefined();
    expect(seen.hidden).toBeUndefined();
    read(500);
    expect(asked).toHaveLength(0);
  });
});

it('tells how far down a river’s bank, bridge or post is seen, in order, and all the way on its water', () => {
  expect([downTo(Low.ground), downTo(Low.water), downTo(Low.dark)]).toEqual([0, 1, 1]);
  for (const [from, to] of [
    [Low.side, Low.post],
    [Low.post, Low.bank],
    [Low.bank, SHOWN.turns],
  ] as const) {
    const steps = Array.from({ length: to - from }, (_, i) => downTo(from + i));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps.at(-1)).toBeLessThan(1);
  }
});
