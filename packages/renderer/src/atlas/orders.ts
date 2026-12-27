/**
 * What the visitor's clicks call for in the simulated streets (SPEC.md §4 "Set off"): each goes along
 * with every step until the simulation has said what comes of it (life/orders.ts), and the map shows
 * where that will be.
 */
import type { Order, OrderKind } from '../life/orders';
import { lifeView } from './people';
import type { AtlasState } from './state';
import { flyTo } from './travel';
import type { Tool, ToolSaid } from './types';
import { viewBounds } from './view';

/** Where nothing answers for so long, s of the clock, nothing will. */
const PATIENCE = 20;

export class OrdersState {
  /** Those that there is no answer to yet. */
  waiting: (Order & { asked: number })[] = [];
  private last = 0;

  add(kind: OrderKind, at: Order['at'], now: number, out?: Order['out']) {
    this.waiting.push({ id: ++this.last, kind, at, asked: now, ...(out && { out }) });
  }
}

/** The simulation's own list comes with all of it. */
const ORDERS: Record<OrderKind, true> = {
  accident: true,
  repair: true,
  train: true,
  garbage: true,
  letout: true,
  vendor: true,
  kites: true,
};
export const isOrder = (tool: Tool): tool is OrderKind => Object.hasOwn(ORDERS, tool);

/** Takes the answers in. `say` tells the visitor, as long as they are still at it. */
export const stepOrders = (
  atlas: AtlasState,
  now: number,
  say: (said: ToolSaid, place?: { from: Order['at']; at: Order['at'] }) => void,
) => {
  const { orders, tools, answers, modules, camera } = atlas;
  if (!orders.waiting.length) return;
  const receipts = lifeView(atlas)?.orders;
  orders.waiting = orders.waiting.filter(({ id, kind, at: from, asked }) => {
    const answer = receipts?.find((one) => one.id === id);
    if (!answer && now - asked < PATIENCE * 1000) return true;
    const { state, at } = answer ?? { state: 'none' as const };
    if (at) {
      answers.touches?.add([modules.touch!.calledFor(kind, at)], now);
      atlas.drawDirty = true;
      const [west, south, east, north] = viewBounds(atlas);
      const inside = at[0] > west && at[0] < east && at[1] > south && at[1] < north;
      // A small screen may not show the place.
      if (!inside && tools.on === kind) flyTo(atlas, { lng: at[0], lat: at[1], zoom: camera.zoom });
    }
    if (tools.on === kind) say(state, at && { from, at });
    return false;
  });
};
