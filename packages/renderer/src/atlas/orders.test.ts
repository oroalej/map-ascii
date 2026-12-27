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
    say = vi.fn();
  const atlas = {
    orders: new OrdersState(),
    tools: { on },
    camera: { lng: 123.5, lat: 13.5, zoom: 18 },
    answers: { touches: { add } },
    modules: { touch: { calledFor: (kind: string, at: unknown) => ({ kind, at }) } },
  } as unknown as AtlasState;
  atlas.orders.add('accident', AT, 0);
  return { atlas, add, say, step: (now: number) => stepOrders(atlas, now, say) };
}
const answer = (receipt: Omit<OrderReceipt, 'id'>) => (life.orders = [{ id: 1, ...receipt }]);
beforeEach(() => {
  life.orders = [];
  flyTo.mockClear();
});

it('sends a click along until there is an answer, and marks where it will be', () => {
  const { atlas, add, say, step } = map();
  step(1000);
  expect(atlas.orders.waiting).toHaveLength(1);
  // That is about another one.
  life.orders = [{ id: 7, state: 'none' }];
  step(1100);
  expect(say).not.toHaveBeenCalled();
  const at = [123.501, 13.5] as const;
  answer({ state: 'comes', at });
  step(1200);
  expect(atlas.orders.waiting).toEqual([]);
  expect(add).toHaveBeenCalledExactlyOnceWith([{ kind: 'accident', at }], 1200);
  expect(say).toHaveBeenCalledExactlyOnceWith('comes', { from: AT, at });
  expect(flyTo).not.toHaveBeenCalled();
});

it('goes to a place that the view does not show', () => {
  const { step } = map();
  answer({ state: 'comes', at: [124.001, 13.5] });
  step(100);
  expect(flyTo).toHaveBeenCalledWith(expect.anything(), { lng: 124.001, lat: 13.5, zoom: 18 });
});

it('says that there is none where nothing answers, and nothing to who does something else', () => {
  const late = map();
  late.step(19_000);
  expect(late.say).not.toHaveBeenCalled();
  late.step(20_100);
  expect(late.say).toHaveBeenCalledExactlyOnceWith('none', undefined);
  const other = map('rain');
  answer({ state: 'comes', at: [124.001, 13.5] });
  other.step(100);
  expect(other.add).toHaveBeenCalledOnce();
  expect(other.say).not.toHaveBeenCalled();
  expect(flyTo).not.toHaveBeenCalled();
});
