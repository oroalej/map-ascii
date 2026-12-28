import { beforeEach, expect, it, vi } from 'vitest';
import * as calls from './calls';
import { jump, JUMP, JumpState, stepJump } from './jump';
import { OrdersState } from './orders';
import type { AtlasState } from './state';
import { useTool } from './tools';
import type { Tool } from './types';

vi.mock('./events', () => ({ endReplay: vi.fn() }));
vi.mock('./storm', () => ({ stormsHere: () => true }));
vi.mock('./state', () => ({ lifeActive: () => true }));
const flyTo = vi.hoisted(() => vi.fn());
vi.mock('./travel', () => ({ flyTo }));
const AT: [number, number] = [123.2, 13.6];
vi.mock('./view', () => ({ footOf: (_: unknown, p: unknown) => p, groundAt: () => AT }));
vi.spyOn(performance, 'now').mockReturnValue(1000);

/** The map with a tool on, and what it says of a click. */
function map(
  on: Tool,
  day: number,
  more: { stormy?: boolean; raining?: string; zoom?: number } = {},
) {
  const emit = vi.fn<(name: string, change?: unknown) => void>();
  const { stormy = false, raining, zoom = 18 } = more;
  const fields = {
    call: vi.fn((): string | undefined => 'plant'),
    grown: vi.fn((): unknown => ({})),
  };
  const atlas = {
    ...{
      emit,
      travel: {},
      mains: {},
      fire: {},
      camera: { zoom },
      tools: { on, calls },
      wild: { fields },
    },
    ...{
      weather: { stormy, raining },
      life: {},
      day: { cityMinutes: day },
      orders: new OrdersState(),
      jumps: new JumpState(),
    },
  } as unknown as AtlasState;
  const said = () =>
    emit.mock.calls.filter(([name]) => name === 'toolchange').map(([, change]) => change);
  return { atlas, emit, fields, said, click: () => useTool(atlas, [0, 0], 'mouse') };
}
beforeEach(() => flyTo.mockClear());

it('asks for a vendor at any hour, but not in a storm', () => {
  const night = map('vendor', 23 * 60, { raining: 'steady' });
  night.click();
  expect(night.atlas.orders.waiting).toMatchObject([{ kind: 'vendor', at: AT }]);
  expect(night.said()).toEqual([{ on: 'vendor', waits: true }]);
  const storm = map('vendor', 720, { stormy: true, raining: 'storm' });
  storm.click();
  expect([storm.atlas.orders.waiting, storm.said()]).toEqual([
    [],
    [{ on: 'vendor', said: 'storm' }],
  ]);
});

it('has the kites wait for the day, and none in the rain', () => {
  const day = map('kites', 16 * 60);
  day.click();
  expect(day.atlas.orders.waiting).toMatchObject([{ kind: 'kites', at: AT }]);
  const rain = map('kites', 16 * 60, { raining: 'drizzle' });
  rain.click();
  expect([rain.atlas.orders.waiting, rain.said()]).toEqual([[], [{ on: 'kites', said: 'storm' }]]);
  const night = map('kites', 22 * 60);
  night.click();
  expect(night.said()).toEqual([
    { on: 'kites', said: 'jump', moment: { minutes: 480 }, waits: true },
  ]);
  expect(night.atlas.orders.waiting).toEqual([]);
  Object.assign(night.atlas.day, { cityMinutes: 480 });
  stepJump(night.atlas, 2000);
  stepJump(night.atlas, 2000 + 1000 * JUMP.settles);
  expect(night.atlas.orders.waiting).toHaveLength(1);
});

it('moves a farm on by day, says what they do now, and goes to the morning first at night', () => {
  const day = map('farm', 720);
  day.click();
  expect(day.emit).toHaveBeenCalledWith('interact', {
    kind: 'farm',
    step: 'plant',
    lng: AT[0],
    lat: AT[1],
  });
  expect(day.said()).toEqual([{ on: 'farm', said: 'comes', of: 'plant' }]);
  const storm = map('farm', 720, { stormy: true });
  storm.click();
  expect(storm.said()).toEqual([{ on: 'farm', said: 'storm', of: 'plant' }]);
  const night = map('farm', 60);
  night.click();
  expect(night.fields.call).not.toHaveBeenCalled();
  expect(night.said()).toEqual([
    { on: 'farm', said: 'jump', moment: { minutes: 480 }, waits: true },
  ]);
  const wet = map('farm', 720);
  Object.assign(wet.atlas.weather, { wetness: { rain: 0.6 } });
  wet.fields.call.mockReturnValue('burn');
  wet.click();
  expect(wet.said()).toEqual([{ on: 'farm', said: 'wet', of: 'burn' }]);
  // Not for a place where no rice grows.
  const none = map('farm', 60);
  none.fields.grown.mockReturnValue(undefined);
  none.fields.call.mockReturnValue(undefined);
  none.click();
  expect(none.said()).toEqual([{ on: 'farm', said: 'none' }]);
});

it('goes nearer first from too far out', () => {
  const { atlas, said, click } = map('vendor', 720, { zoom: 16 });
  click();
  expect(flyTo).toHaveBeenCalledOnce();
  expect([atlas.orders.waiting, said()]).toEqual([[], [{ on: 'vendor', said: 'nearer' }]]);
});

it('goes by the last click while the map is on its way to the day', () => {
  const { atlas, click, fields } = map('farm', 23 * 60);
  click();
  Object.assign(atlas.day, { cityMinutes: 480 });
  stepJump(atlas, 1e9);
  click();
  expect(fields.call).not.toHaveBeenCalled();
  stepJump(atlas, 2e9);
  stepJump(atlas, 2e9 + 1000 * JUMP.settles);
  stepJump(atlas, 3e9);
  expect(fields.call).toHaveBeenCalledOnce();
});

it('has kites wait until the sun is up on the shortest day too', () => {
  const { said, click } = map('kites', 6.5 * 60);
  click();
  expect(said()).toMatchObject([{ said: 'jump' }]);
});

it('keeps a click that comes sooner than what it needs, for as long as its tool is on', async () => {
  const early = map('farm', 720);
  early.atlas.tools.calls = undefined;
  early.click();
  expect(early.fields.call).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(early.fields.call).toHaveBeenCalledOnce());
  const gone = map('farm', 720);
  gone.atlas.tools.calls = undefined;
  gone.click();
  gone.atlas.tools.on = 'fire';
  // Of several the last one; and none where the map has moved meanwhile, or is gone.
  const [twice, moved, left] = [map('farm', 720), map('farm', 720), map('farm', 720)];
  for (const { atlas, click } of [twice, twice, moved, left]) {
    atlas.tools.calls = undefined;
    click();
  }
  Object.assign(moved.atlas.camera, { lng: 1 });
  left.atlas.destroyed = true;
  await vi.waitFor(() => expect(left.atlas.tools.calls).toBeDefined());
  await vi.waitFor(() => expect(twice.fields.call).toHaveBeenCalledOnce());
  for (const { fields } of [gone, moved, left]) expect(fields.call).not.toHaveBeenCalled();
  // What the streets answer needs none of it.
  const vendor = map('vendor', 720);
  vendor.atlas.tools.calls = undefined;
  vendor.click();
  expect(vendor.atlas.orders.waiting).toHaveLength(1);
});

it('tells of a click that missed that the one before is still to come true, and of a jump that never got there', () => {
  const { atlas, said, click, fields } = map('farm', 60);
  click();
  fields.grown.mockReturnValue(undefined);
  fields.call.mockReturnValue(undefined);
  click();
  expect(said().at(-1)).toEqual({ on: 'farm', said: 'none', waits: true });
  expect(atlas.jumps.waits).toBeDefined();
  const lost = vi.fn();
  stepJump(atlas, 1000 + 1000 * JUMP.patience, lost);
  expect(lost).not.toHaveBeenCalled();
  stepJump(atlas, 1001 + 1000 * JUMP.patience, lost);
  stepJump(atlas, 1e9, lost);
  expect(lost).toHaveBeenCalledOnce();
});

it('drops what a click asked for once another hour or month is picked, and says that once', () => {
  const { atlas, click } = map('kites', 22 * 60);
  const lost = vi.fn();
  click();
  Object.assign(atlas.life, { time: 480 });
  stepJump(atlas, 1100, lost);
  Object.assign(atlas.life, { time: 1200 });
  stepJump(atlas, 1200, lost);
  expect(atlas.jumps.waits).toBeUndefined();
  stepJump(atlas, 1000 + 1000 * (JUMP.patience + 1), lost);
  expect(lost).toHaveBeenCalledExactlyOnceWith('dropped');
  // In another month the hour stays, but not the day that a school had been out on.
  const does = vi.fn();
  jump(atlas, { minutes: 990, day: 20_822 }, 1000, does);
  Object.assign(atlas.life, { time: 990, day: 20_822 });
  stepJump(atlas, 1100, lost);
  Object.assign(atlas.life, { day: undefined });
  stepJump(atlas, 1200, lost);
  expect(lost.mock.calls).toEqual([['dropped'], ['dropped']]);
  expect(does).not.toHaveBeenCalled();
});
