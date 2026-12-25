import { expect, it, vi } from 'vitest';
import { classId } from '../classes';
import type { FeatureInfo } from '../raster/geometry';
import type { ReadRect } from '../readback';
import type { Meters } from '../life/sky';
import { woodsStand } from '../life/woods';
import { readGround, readPatch, type Patch, type TouchedGround } from './ground';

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

/** Reads of a ground where `at` says which class and feature each sample has: of a click by default. */
function read(
  at: (x: number, y: number) => readonly [cls: string, index: number, told?: number],
  cell: readonly [number, number] = [10, 10],
  dropped = -1,
  reading: typeof readGround = readGround,
  flooded = 0,
  meters: Meters = [0, 0],
) {
  const rects: ReadRect[] = [];
  const answers: (() => void)[] = [];
  const done = vi.fn<(ground: TouchedGround | undefined, feature: FeatureInfo | null) => void>();
  reading(
    {
      request(_fbo, attachment, rect, data, retired) {
        rects.push(rect);
        answers.push(() => {
          const texels = new Uint8Array(rect.width * rect.height * 4);
          for (let i = 0; i < texels.length / 4; i++) {
            const [cls, index, told = 0] = at(
              rect.x + (i % rect.width),
              rect.y + Math.floor(i / rect.width),
            );
            texels[i * 4] = attachment === 100 ? classId(cls) : index;
            if (attachment === 100) texels[i * 4 + 1] = told;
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
      meters,
      flooded,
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
  expect(ground!.kindAt(-10, -15)).toBe('water');
  // Past the edge of what is drawn.
  expect(ground!.kindAt(-10.6, 0)).toBeUndefined();
  expect(ground!.kindAt(0, 16)).toBeUndefined();
  expect([ground!.readAt(0, 14), ground!.readAt(0, 16)]).toEqual([true, false]);
});

it('takes the parts of a building for the building, and a campus for ground', () => {
  const { ground } = read((x) => (x < 24 ? ['building', 1] : ['building_part', 2]));
  expect(ground).toMatchObject({ kind: 'building', feature: HOUSE });
  expect(ground!.sameAt(3, 0)).toBe(true);
  // It is told of all the same, for whoever asks what a click was on.
  const campus = read(() => ['building_school', 3]);
  expect(campus.done.mock.calls).toEqual([[undefined, CAMPUS]]);
});

it('finds the flood on streets first, then beside them, and never on a river or a roof', () => {
  const kind = (cls: string, flooded: number) =>
    read(() => [cls, 0], [10, 10], -1, readGround, flooded).ground?.kind;
  expect(['road_minor', 'path', 'grass'].map((cls) => kind(cls, 0.1))).toEqual([
    'flood',
    undefined,
    'grass',
  ]);
  expect(['road_minor', 'path', 'grass'].map((cls) => kind(cls, 0.3))).toEqual([
    'flood',
    'flood',
    'flood',
  ]);
  expect(['water_river', 'tree_crown', 'farmland'].map((cls) => kind(cls, 0.3))).toEqual([
    'water',
    'crown',
    'grass',
  ]);
  expect(kind('road_minor', 0.02)).toBeUndefined();
  expect(read(() => ['building', 1], [10, 10], -1, readGround, 0.3).ground?.kind).toBe('building');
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
  expect(lost.done.mock.calls).toEqual([[undefined, null]]);
  expect(read(() => ['grass', 0], [-90, 10]).done.mock.calls).toEqual([[undefined, null]]);
  expect(read(() => ['road_minor', 0]).done.mock.calls).toEqual([[undefined, null]]);
});

it('reads as much round a place as is asked, whether or not anything there answers a click', () => {
  let patch: Patch | undefined;
  const { rects } = read(
    (x) => (x < 24 ? ['road_minor', 0] : ['farmland', 1]),
    [10, 10],
    -1,
    (reads, at, frame) => readPatch(reads, at, frame, [6, 3], (found) => (patch = found)),
  );
  expect([patch!.kindAt(0, 0), patch!.kindAt(3, 0)]).toEqual([undefined, 'grass']);
  expect([patch!.classAt(0, 0), patch!.classAt(3, 0)]).toEqual(['road_minor', 'farmland']);
  expect(patch!.featureAt(3, 0)).toBe(HOUSE);
  expect([patch!.readAt(5, 0), patch!.readAt(7, 0), patch!.readAt(0, 4)]).toEqual([
    true,
    false,
    false,
  ]);
  expect(patch!.classAt(7, 0)).toBeUndefined();
  for (const { width, height } of rects) expect([width, height]).toEqual([25, 13]);
});

it('takes the clearing of a wood for grass, but not the band along a creek', () => {
  const places = Array.from({ length: 4000 }, (_, i): Meters => [(i % 80) * 6, Math.floor(i / 80) * 6]); // prettier-ignore
  const [clearing, thick] = [0, 1].map((stands) => places.find((at) => woodsStand(at) === stands)!);
  const kind = (meters: Meters, told = 0) =>
    read(() => ['trees', 0, told], [10, 10], -1, readGround, 0, meters).ground?.kind;
  expect(kind(clearing!)).toBe('grass');
  expect(kind(thick!)).toBe('crown');
  expect(kind(clearing!, 255)).toBe('crown');
});
