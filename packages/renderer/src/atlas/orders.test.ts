import { beforeEach, expect, it, vi } from 'vitest';
import type { OrderReceipt } from '../life/orders';
import { OrdersState, stepOrders } from './orders';
import type { AtlasState } from './state';

const life = vi.hoisted(() => ({ orders: [] as unknown[] }));
vi.mock('./people', () => ({ lifeView: () => life }));
const flyTo = vi.hoisted(() => vi.fn());
vi.mock('./travel', () => ({ flyTo }));
vi.mock('./view', () => ({ viewBounds: () => [123, 13, 124, 14] }));

const AT = [123.5, 13.5] as const;
function map(on: string | null = 'accident') {
  const add = vi.fn(),
    drop = vi.fn(),
    say = vi.fn();
  const atlas = {
    orders: new OrdersState(),
    tools: { on },
    camera: { lng: 123.5, lat: 13.5, zoom: 18 },
    answers: { touches: { add, drop } },
    modules: { touch: { calledFor: (kind: string, at: unknown) => ({ kind, at }) } },
  } as unknown as AtlasState;
  atlas.orders.add('accident', AT, 0);
  return { atlas, add, drop, say, step: (now: number) => stepOrders(atlas, now, say) };
}
const answer = (receipt: Omit<OrderReceipt, 'id'>) => (life.orders = [{ id: 1, ...receipt }]);
beforeEach(() => {
  life.orders = [];
  flyTo.mockClear();
});

it('sends a click along until there is an answer, and marks where it will be', () => {
  const { atlas, add, say, step } = map();
  step(100);
  expect(atlas.orders.waiting).toHaveLength(1);
  // That is about another one.
  life.orders = [{ id: 7, state: 'none' }];
  step(200);
  expect(say).not.toHaveBeenCalled();
  const at = [123.501, 13.5] as const;
  answer({ state: 'comes', at });
  step(300);
  expect(atlas.orders.waiting).toEqual([]);
  expect(add).toHaveBeenCalledExactlyOnceWith([{ kind: 'accident', at }], 300);
  expect(say).toHaveBeenCalledExactlyOnceWith('comes', { from: AT, at });
  expect(flyTo).not.toHaveBeenCalled();
});

it('says once that a place is looked for where that takes a moment', () => {
  const { atlas, say, step } = map();
  for (const now of [100, 600, 700, 3000]) step(now);
  expect(say).toHaveBeenCalledExactlyOnceWith('looks');
  answer({ state: 'none' });
  // By then it waits no more.
  say.mockImplementation(() => expect(atlas.orders.waiting).toEqual([]));
  step(3100);
  expect(say).toHaveBeenLastCalledWith('none', undefined);
  // Nor to somebody who does something else by then.
  const other = map('fire');
  life.orders = [];
  other.step(2000);
  expect(other.say).not.toHaveBeenCalled();
});

it('goes to a place that the view does not show', () => {
  const { step } = map();
  answer({ state: 'comes', at: [124.001, 13.5] });
  step(100);
  expect(flyTo).toHaveBeenCalledWith(expect.anything(), { lng: 124.001, lat: 13.5, zoom: 18 });
});

it('leaves the view where it is when the mark moves later on', () => {
  const { add, step } = map();
  answer({ state: 'comes', at: [124.001, 13.5], followed: true });
  step(100);
  answer({ state: 'comes', at: [124.002, 13.5], followed: true });
  step(60_000);
  answer({ state: 'here', at: [124.003, 13.5] });
  step(90_000);
  expect(add).toHaveBeenCalledTimes(2);
  expect(flyTo).toHaveBeenCalledTimes(1);
});

it('follows one on its way, moves its mark along, and says once it is there or lost', () => {
  const { atlas, add, drop, say, step } = map();
  const [first, then] = [[123.501, 13.5] as const, [123.502, 13.5] as const];
  answer({ state: 'comes', at: first, followed: true });
  step(100);
  answer({ state: 'comes', at: [...first], followed: true });
  step(60_000);
  expect(add).toHaveBeenCalledTimes(1);
  expect(say).toHaveBeenCalledTimes(1);
  answer({ state: 'comes', at: then, followed: true });
  step(60_100);
  expect(add).toHaveBeenLastCalledWith([{ kind: 'accident', at: then }], 60_100);
  expect(say).toHaveBeenLastCalledWith('comes', { from: AT, at: then });
  expect(atlas.orders.waiting).toHaveLength(1);
  expect(drop).not.toHaveBeenCalled();
  answer({ state: 'here', at: then });
  step(90_000);
  expect(say).toHaveBeenLastCalledWith('here', { from: AT, at: then });
  expect(drop).toHaveBeenCalledExactlyOnceWith('called/1');
  expect([add.mock.calls.length, atlas.orders.waiting.length]).toEqual([2, 0]);
});

it('says that one is lost of which nothing is heard any more', () => {
  const { drop, say, step } = map();
  answer({ state: 'comes', at: AT, followed: true });
  step(100);
  life.orders = [];
  step(20_000);
  expect(say).toHaveBeenCalledTimes(1);
  step(20_200);
  expect(say).toHaveBeenLastCalledWith('lost', undefined);
  expect(drop).toHaveBeenCalledOnce();
});

it('says that there is none where nothing answers, and nothing to who does something else', () => {
  const late = map();
  late.step(19_000);
  expect(late.say).toHaveBeenCalledExactlyOnceWith('looks');
  late.step(20_100);
  expect(late.say).toHaveBeenLastCalledWith('none', undefined);
  const other = map('rain');
  answer({ state: 'comes', at: [124.001, 13.5] });
  other.step(100);
  expect(other.add).toHaveBeenCalledOnce();
  expect(other.say).not.toHaveBeenCalled();
  expect(flyTo).not.toHaveBeenCalled();
});
