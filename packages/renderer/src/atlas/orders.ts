/**
 * What the visitor's clicks call for in the simulated streets (SPEC.md §4 "Set off"): each goes along
 * with every step until the simulation has said what comes of it (life/orders.ts), and the map shows
 * where that will be. One that is followed goes along until it is there, or lost on its way.
 */
import type { Order, OrderKind } from '../life/orders';
import { lifeView } from './people';
import type { AtlasState } from './state';
import { flyTo } from './travel';
import type { Tool, ToolSaid } from './types';
import { viewBounds } from './view';

/** Where nothing answers for so long, s of the clock, nothing will. */
const PATIENCE = 20;
/** And after so long, s, somebody is told that a place is still looked for. */
const LOOKS = 0.5;

export class OrdersState {
  /** Those that there is no last answer to yet: when one was last heard of, and where its mark is. */
  waiting: (Order & { asked: number; marked?: Order['at']; told?: true })[] = [];
  private last = 0;

  add(kind: OrderKind, at: Order['at'], now: number, out?: Order['out']) {
    this.waiting.push({ id: ++this.last, kind, at, asked: now, ...(out && { out }) });
  }
}

const calledKey = (id: number) => `called/${id}`;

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
  // Told once it is known which of them still wait.
  const tells: Parameters<typeof say>[] = [];
  orders.waiting = orders.waiting.filter((one) => {
    const { id, kind, at: from, asked, marked } = one;
    const answer = receipts?.find((other) => other.id === id);
    if (!answer && now - asked < PATIENCE * 1000) {
      if (!marked && !one.told && now - asked >= LOOKS * 1000) {
        one.told = true;
        if (tools.on === kind) tells.push(['looks']);
      }
      return true;
    }
    const { state, at, followed } = answer ?? {
      state: marked ? ('lost' as const) : ('none' as const),
    };
    if (answer) one.asked = now;
    // Nothing new.
    if (followed && marked && marked[0] === at![0] && marked[1] === at![1]) return true;
    one.marked = at;
    if (marked && !followed) answers.touches?.drop(calledKey(id));
    if (at && (!marked || followed)) {
      answers.touches?.add([modules.touch!.calledFor(kind, at, followed && calledKey(id))], now);
      atlas.drawDirty = true;
      const [west, south, east, north] = viewBounds(atlas);
      const inside = at[0] > west && at[0] < east && at[1] > south && at[1] < north;
      // A small screen may not show the place. Where it moves later on they may be looking elsewhere.
      if (!inside && !marked && tools.on === kind)
        flyTo(atlas, { lng: at[0], lat: at[1], zoom: camera.zoom });
    }
    if (tools.on === kind) tells.push([state, at && { from, at }]);
    return !!followed;
  });
  for (const tell of tells) say(...tell);
};
