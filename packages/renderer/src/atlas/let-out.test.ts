import { epochDay } from '@atlas/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import { hoursOf, nextEnd } from './let-out';
import { callLetOut } from './let-out';
import { JUMP, jump, JumpState, stepJump } from './jump';
import type { AtlasState } from './state';
import type { LetOutKind } from '../life/crowds/let-out';
import { placeCode } from '../life/geometry';
import { tileToLngLat } from '../raster/geometry';

const tiles = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('./events', () => ({ endReplay: vi.fn() }));
vi.mock('./mains', () => ({ streetsAround: () => tiles.list }));
vi.mock('./answers', () => ({ feelAt: vi.fn() }));

const TILE = { z: 16, x: 55192, y: 30266 };
const place = (x: number, y: number) => tileToLngLat(TILE, { x, y });
/** Classes until December 18 and from January 4, and Mass on Sundays and in the evening. */
const calendar = {
  terms: [
    { from: { month: 1, day: 4 }, to: { month: 4, day: 8 } },
    { from: { month: 6, day: 8 }, to: { month: 12, day: 18 } },
  ],
  holidays: [],
};
const SUNDAY = epochDay(2026, 12, 27);
function map(day: number, minutes: number, month?: number) {
  const emit = vi.fn(),
    add = vi.fn();
  const atlas = {
    options: {
      cityLife: {
        schedules: {
          school: { weekdays: [1, 2, 3, 4, 5], in: '07:30', out: '16:30' },
          worship: [
            { weekdays: [0], times: ['09:00', '07:30'] },
            { weekdays: [1, 2, 3, 4, 5], times: ['17:30'] },
          ],
        },
      },
    },
    gatherings: { file: { calendar } },
    day: { folkloreDate: { epochDay: day }, cityMinutes: minutes },
    life: { month },
    zone: { lng: 0 },
    now: () => new Date(SUNDAY * 86_400_000),
    jumps: new JumpState(),
    orders: { add },
    answers: {},
    emit,
  } as unknown as AtlasState;
  return { atlas, emit, add };
}
const next = (kind: LetOutKind, day: number, minutes: number) =>
  nextEnd(hoursOf(map(day, minutes).atlas, kind), day, minutes);

beforeEach(() => {
  const places = [1000, 1000, placeCode('school'), 60, 1, 3000, 3000, placeCode('worship'), 40, 1];
  tiles.list = [{ tile: TILE, life: { places: Float32Array.from(places) } }];
});

it('knows when a school lets out next: on a day of classes, over the holidays and in another year', () => {
  expect(next('school', SUNDAY, 600)).toEqual({ day: epochDay(2027, 1, 4), minutes: 990 });
  expect(next('school', epochDay(2026, 12, 17), 300)).toEqual({ day: epochDay(2026, 12, 17), minutes: 990 }); // prettier-ignore
  expect(next('school', epochDay(2026, 12, 17), 1100)).toEqual({ day: epochDay(2026, 12, 18), minutes: 990 }); // prettier-ignore
});

it('knows when the next service ends', () => {
  expect(next('church', SUNDAY, 520)).toEqual({ day: SUNDAY, minutes: 598 });
  expect(next('church', SUNDAY, 700)).toEqual({ day: SUNDAY + 1, minutes: 1108 });
});

it('lets out at once whoever has classes, or hears Mass', () => {
  const { atlas, emit, add } = map(epochDay(2026, 12, 17), 600);
  const say = vi.fn();
  callLetOut(atlas, place(1010, 1010), 0, say);
  expect(emit).toHaveBeenCalledExactlyOnceWith('interact', expect.objectContaining({ kind: 'letout', of: 'school' })); // prettier-ignore
  expect(say).toHaveBeenCalledExactlyOnceWith(undefined, { of: 'school' });
  stepJump(atlas, 1000);
  expect(add).toHaveBeenCalledExactlyOnceWith('letout', expect.any(Array), 1000, 'school');
});

it('has the map go to when they come out next, and only then rings', () => {
  const { atlas, emit } = map(SUNDAY, 600);
  const say = vi.fn();
  callLetOut(atlas, place(1000, 1000), 0, say);
  const moment = { day: epochDay(2027, 1, 4), minutes: 990, month: 1 };
  expect(say).toHaveBeenCalledExactlyOnceWith('jump', { of: 'school', moment });
  stepJump(atlas, 500);
  expect(emit).not.toHaveBeenCalled();
  Object.assign(atlas.day, { folkloreDate: { epochDay: moment.day }, cityMinutes: 990 });
  stepJump(atlas, 1000);
  stepJump(atlas, 1000 + 1000 * JUMP.settles);
  expect(emit).toHaveBeenCalledOnce();
});

it('begins with the month that is picked', () => {
  const { atlas } = map(SUNDAY, 600, 3);
  const say = vi.fn();
  callLetOut(atlas, place(1000, 1000), 0, say);
  const moment = { day: epochDay(2027, 3, 1), minutes: 990, month: 3 };
  expect(say.mock.calls[0]![1]).toMatchObject({ moment });
});

it('has nobody to let out anywhere else', () => {
  const { atlas } = map(SUNDAY, 600);
  const say = vi.fn();
  callLetOut(atlas, place(2000, 2000), 0, say);
  expect(say).toHaveBeenCalledExactlyOnceWith('none');
});

it('gives up a jump that never comes', () => {
  const { atlas } = map(SUNDAY, 600);
  const does = vi.fn();
  jump(atlas, { minutes: 480 }, 0, does);
  stepJump(atlas, 1000 * JUMP.patience + 1);
  atlas.day.cityMinutes = 480;
  stepJump(atlas, 20_000);
  expect(does).not.toHaveBeenCalled();
});
