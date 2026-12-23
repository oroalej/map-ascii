import { expect, it, vi } from 'vitest';
import { classId } from '../classes';
import type { FeatureInfo } from '../raster/geometry';
import type { ReadRect } from '../readback';
import { readGround, type TouchedGround } from './ground';

const [WIDTH, HEIGHT] = [40, 60];
const HOUSE: FeatureInfo = { id: 'osm:way/1', class: 'building', height: 5 };
const PART: FeatureInfo = {
  id: 'osm:way/2',
  class: 'building_part',
  height: 9,
  parentId: HOUSE.id,
};
const CAMPUS: FeatureInfo = { id: 'osm:way/3', class: 'building_school' };
const FEATURES = [HOUSE, PART, CAMPUS];

/** Reads of a ground where `at` says which class and feature each sample has. */
function read(
  at: (x: number, y: number) => readonly [string, number],
  cell: readonly [number, number] = [10, 10],
  dropped = -1,
) {
  const rects: ReadRect[] = [];
  const answers: (() => void)[] = [];
  const done = vi.fn<(ground: TouchedGround | undefined) => void>();
  readGround(
    {
      request(_fbo, attachment, rect, data, retired) {
        rects.push(rect);
        answers.push(() => {
          const texels = new Uint8Array(rect.width * rect.height * 4);
          for (let i = 0; i < texels.length / 4; i++) {
            const [cls, index] = at(rect.x + (i % rect.width), rect.y + Math.floor(i / rect.width));
            texels[i * 4] = attachment === 100 ? classId(cls) : index;
          }
          if (attachment !== dropped) data(texels);
          retired?.();
        });
      },
    },
    [123, 13],
    {
      targets: { sub: { width: WIDTH, height: HEIGHT, fbo: {} } } as never,
      cell,
      cellMeters: [1, 1.5],
      attachments: [100, 102],
      featureAt: (index) => FEATURES[index - 1] ?? null,
    },
    done,
  );
  for (const answer of answers) answer();
  return { rects, done, ground: done.mock.calls[0]?.[0] };
}

it('reads what lies around a click, by meters from it', () => {
  // Two samples to a meter each way: the click is on the 20th across and the 30th down.
  const { ground, done } = read((x, y) => (x < 24 ? ['water_river', 0] : ['grass', y]));
  expect(done).toHaveBeenCalledOnce();
  expect(ground).toMatchObject({ kind: 'water', feature: null, at: [123, 13] });
  expect(ground!.kindAt(1.9, 0)).toBe('water');
  expect(ground!.kindAt(2.1, 0)).toBe('grass');
  expect(ground!.classAt(-10, -15)).toBe(classId('water_river'));
  // Past the edge of what is drawn.
  expect(ground!.kindAt(-10.6, 0)).toBeUndefined();
  expect(ground!.classAt(0, 16)).toBe(0);
  expect([ground!.readAt(0, 14), ground!.readAt(0, 16)]).toEqual([true, false]);
});

it('takes the parts of a building for the building, and a campus for ground', () => {
  const { ground } = read((x) => (x < 24 ? ['building', 1] : ['building_part', 2]));
  expect(ground).toMatchObject({ kind: 'building', feature: HOUSE });
  expect(ground!.sameAt(3, 0)).toBe(true);
  expect(read(() => ['building_school', 3]).ground).toBeUndefined();
});

it('stays inside what is drawn, and answers once also when a read is lost', () => {
  const { rects } = read(() => ['grass', 0], [0.5, 19.5]);
  for (const { x, y, width, height } of rects) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(WIDTH);
    expect(y + height).toBeLessThanOrEqual(HEIGHT);
  }
  const lost = read(() => ['grass', 0], [10, 10], 102);
  expect(lost.done.mock.calls).toEqual([[undefined]]);
  expect(read(() => ['grass', 0], [-90, 10]).done.mock.calls).toEqual([[undefined]]);
  expect(read(() => ['road_minor', 0]).done.mock.calls).toEqual([[undefined]]);
});
