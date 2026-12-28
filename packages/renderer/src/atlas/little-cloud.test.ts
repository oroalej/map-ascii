import { beforeEach, expect, it, vi } from 'vitest';
import { LittleClouds } from '../touch/cloud';
import { holdCloud, parkCloud, sendCloudOff, stepCloud, unparkCloud } from './little-cloud';
import type { AtlasState } from './state';

vi.mock('./view', () => ({
  groundAt: (_: unknown, [x, y]: [number, number]) => [123 + x / 1e6, 13 - y / 1e6],
}));
const cleared = vi.hoisted(() => vi.fn());
vi.mock('./pointer', () => ({ clearHover: cleared, clearLifePointer: vi.fn() }));
vi.mock('./weather', () => ({ worldWind: () => ({ from: 270, dir: [1, 0], strength: 0 }) }));

const emit = vi.fn();
const sent = (event: string): unknown[] =>
  emit.mock.calls.filter(([name]) => name === event).map(([, what]) => what as unknown);
const heard = () => sent('interact');
const told = () => sent('cloudchange');
function mapWith() {
  const answers = {
    clouds: new LittleClouds(),
    touching: [],
    showers: [],
    cloudTold: false,
  } as unknown as AtlasState['answers'];
  const atlas = {
    answers,
    camera: { lng: 123, lat: 13, zoom: 19 },
    pointer: { mouseAt: null as readonly [number, number] | null },
    travel: { flight: null as object | null },
    life: { enabled: true },
    timeline: { playbill: {} },
    modules: { touch: { TOUCH_ZOOM: 17 } },
    start: 0,
    emit,
  } as unknown as AtlasState;
  let now = 0;
  const run = (seconds: number) => {
    for (let i = Math.round(seconds * 20); i > 0; i--) {
      answers.touching = [];
      stepCloud(atlas, (now += 50));
    }
  };
  run(0.05);
  const x = () => (answers.clouds!.drawn()[0]!.at[0] - 123) * 1e6;
  return { atlas, answers, run, x };
}
beforeEach(() => vi.clearAllMocks());

it('stays after the hold ends, goes with the mouse, and leaves at the next click alone', () => {
  const { atlas, answers, run, x } = mapWith();
  atlas.pointer.mouseAt = [10, 10];
  expect(sendCloudOff(atlas)).toBe(false);
  const grip = holdCloud(atlas, [123, 13], [10, 10], 'mouse')!;
  run(1);
  grip.end(false);
  run(60);
  expect(x()).toBeCloseTo(10, 0);
  atlas.pointer.mouseAt = [300, 10];
  run(2);
  expect(x()).toBeCloseTo(300, 0);
  expect(answers.showers[0]!.rain).toBe(1);
  expect(sendCloudOff(atlas)).toBe(true);
  run(3);
  expect(answers.touching).toEqual([]);
  expect(sendCloudOff(atlas)).toBe(false);
  expect(told()).toEqual([true, false]);
  expect(heard()).toMatchObject([{ kind: 'raincloud', comes: true }, { comes: false }]);
});

it('stays where a finger left it, and comes when that holds on somewhere else', () => {
  const { atlas, run, x } = mapWith();
  const grip = holdCloud(atlas, [123, 13], [0, 0], 'touch')!;
  grip.move!([50, 0]);
  grip.end(false);
  run(5);
  expect(x()).toBeCloseTo(50, 0);
  expect(holdCloud(atlas, [123, 13], [200, 0], 'touch')).toBeDefined();
  run(3);
  expect(x()).toBeCloseTo(200, 0);
  expect(heard()).toHaveLength(1);
});

it('takes a slow click of the mouse for a click', () => {
  const { atlas, answers, run } = mapWith();
  holdCloud(atlas, [123, 13], [0, 0], 'mouse');
  run(1);
  expect(holdCloud(atlas, [123, 13], [0, 0], 'mouse')).toBeUndefined();
  expect(answers.clouds!.isOut).toBe(false);
});

it('hides on a flight and from afar, where a click is one like any other', () => {
  const { atlas, answers, run } = mapWith();
  holdCloud(atlas, [123, 13], [0, 0], 'mouse');
  run(1);
  atlas.camera = { ...atlas.camera, zoom: 15 };
  run(1);
  expect(sendCloudOff(atlas)).toBe(false);
  expect(answers.touching).toEqual([]);
  atlas.camera = { ...atlas.camera, zoom: 19 };
  run(1);
  expect(answers.clouds!.shown).toBe(true);
  expect(told()).toEqual([true, false, true]);
  // Whatever the mouse rested on meanwhile is no longer pointed out.
  expect(cleared).toHaveBeenCalledTimes(2);
});

it('parks clouds that another click sends off, and all of them leave with today', () => {
  const { atlas, answers, run } = mapWith();
  expect(parkCloud(atlas, [123, 13])).toBe('parked');
  expect(parkCloud(atlas, [123.01, 13])).toBe('parked');
  run(3);
  expect(answers.showers.filter(({ rain }) => rain === 1)).toHaveLength(2);
  expect(told()).toEqual([]);
  expect(unparkCloud(atlas, [123.02, 13])).toBe(false);
  expect(parkCloud(atlas, [123, 13])).toBe('unparked');
  expect(heard()).toMatchObject([{ comes: true }, { comes: true }, { comes: false, lng: 123 }]);
  run(3);
  expect(answers.showers.filter(({ rain }) => rain === 1)).toHaveLength(1);
  Object.assign(atlas.timeline.playbill, { story: {} });
  run(3);
  expect(answers.showers.filter(({ rain }) => rain > 0)).toEqual([]);
});
