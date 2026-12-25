import { beforeEach, expect, it } from 'vitest';
import { classId } from '../classes';
import { skyAnchor, type Meters } from '../life/sky';
import type { Readback } from '../readback';
import { Below, BELOW, placeOf } from './below';
import type { SightScene } from './sights';

const anchor = skyAnchor([123, 13, 123.2, 13.2]);
const reach: Meters = [40, 25];

let below: Below;
let now: number;
/** What is still to be read, an entry for each of the two attachments. */
let asked: { bytes: number; done: (data: Uint8Array) => void; retired?: () => void }[];
let at: Meters;
let camera: SightScene['camera'];
const look = (east: number, south: number, zoom = 19.5) => {
  at = [east, south];
  const [lng, lat] = placeOf(anchor, at);
  camera = { lng, lat, zoom };
};
beforeEach(() => {
  below = new Below();
  now = 0;
  asked = [];
  look(100, 100);
});
const reads: Pick<Readback, 'request'> = {
  request: (_fbo, _attachment, { width, height }, done, retired) =>
    asked.push({ bytes: width * height * 4, done, retired }),
};
/** So many seconds on, ten frames in each. */
const run = (seconds: number, more: Partial<SightScene> = {}) => {
  const [[west, north], [east, south]] = [-1, 1].map((side) =>
    placeOf(anchor, [at[0] + side * reach[0], at[1] + side * reach[1]]),
  ) as [[number, number], [number, number]];
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    below.step({
      ...{ now, camera, anchor, bounds: [west, south, east, north], lively: true, storm: true },
      wind: { from: 270, dir: [1, 0], strength: 1.5 },
      ground: () => ({
        reads,
        frame: {
          targets: { sub: { width: 400, height: 300, fbo: {} } },
          ...{ cell: [100, 50], cellMeters: [0.4, 0.5], attachments: [0, 2] },
          featureAt: () => null,
        },
      }),
      ...more,
    } as SightScene);
  }
};
/** The GPU answers, with a street everywhere; or what was asked for is dropped. */
const answer = (dropped = false) => {
  for (const { bytes, done, retired } of asked.splice(0)) {
    if (!dropped) done(new Uint8Array(bytes).fill(classId('road_minor')));
    retired?.();
  }
};

it('reads the ground in view once, and again a while later', () => {
  run(1);
  expect(asked).toHaveLength(2);
  answer();
  expect(below.lie!.patch.classAt(5, -3)).toBe('road_minor');
  expect(below.lie!.at[0]).toBeCloseTo(100, 3);
  expect(below.window.reach[0]).toBeCloseTo(40, 3);
  run(BELOW.again / 1000 - 2);
  expect(asked).toHaveLength(0);
  run(3);
  expect(asked).toHaveLength(2);
});

it('reads it again once the view has come to rest elsewhere, or has gone far', () => {
  run(1);
  answer();
  for (let i = 0; i < 5; i++) {
    look(100 + 2 * i, 100);
    run(0.1);
  }
  expect(asked).toHaveLength(0);
  run(1);
  expect(asked).toHaveLength(2);
  answer();
  look(160, 100);
  run(0.1);
  expect(asked).toHaveLength(2);
});

it('asks again soon where a read was dropped', () => {
  run(1);
  answer(true);
  expect(below.lie).toBeUndefined();
  run(BELOW.dropped / 1000);
  expect(asked).toHaveLength(2);
  answer();
  expect(below.lie).toBeDefined();
});

it('waits for a slow machine and takes what it says, unless the map is elsewhere by then', () => {
  run(20);
  expect(asked).toHaveLength(2);
  answer();
  expect(below.lie).toBeDefined();
  run(20);
  expect(asked).toHaveLength(2);
  below.clear();
  answer();
  expect(below.lie).toBeUndefined();
});

it('reads nothing in a light wind, with Life off or from afar, and keeps nothing there', () => {
  run(20, { storm: false, wind: { from: 270, dir: [1, 0], strength: 0.7 } });
  run(20, { lively: false });
  run(20, { wind: null });
  look(100, 100, BELOW.zoom - 0.1);
  run(20);
  expect(asked).toHaveLength(0);
  look(100, 100);
  run(1);
  answer();
  expect(below.lie).toBeDefined();
  look(100, 100, BELOW.zoom - 0.1);
  run(0.1);
  expect(below.lie).toBeUndefined();
});
