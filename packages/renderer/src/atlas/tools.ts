/**
 * What the visitor sets off with a click (SPEC.md §4 "Set off"): while the menu's Brownout is on, a click
 * takes the power of a block or brings it back, while Fire is on, it sets a building alight, while Rain
 * is, it parks a cloud or sends it off, and the others call for something in the streets (atlas/orders.ts).
 * Until then clicks do what they always do, and only one of them is on at a time.
 */
import { characterMeters } from '../characters';
import type * as CallsModule from './calls';
import { fanning } from './fire';
import { feelAt } from './answers';
import { dropHold } from './holds';
import { jump, stepJump } from './jump';
import { parkCloud, sendCloudOff } from './little-cloud';
import { reportOutage, streetsAround } from './mains';
import { isOrder, stepOrders } from './orders';
import { type AtlasState, lifeActive } from './state';
import { stormsHere } from './storm';
import { flyTo } from './travel';
import type { Tool, ToolChange, ToolSaid } from './types';
import { footOf, groundAt } from './view';

export const TOOL_CURSOR = 'crosshair';
const TOOLS = {
  /** From farther out than that a click goes nearer first: nobody could tell a block, or a house, from the next one. */
  zoom: {
    ...{ brownout: 15.5, fire: 16.5, rain: 17, lightning: 17 },
    ...{ accident: 16.5, repair: 16.5, train: 15.5, garbage: 16.5 },
    ...{ letout: 16.5, farm: 17, vendor: 17, kites: 16.5 },
  } satisfies Record<Tool, number>,
  /** And so near. */
  near: 17.6,
  /** A house is still clicked so many characters beside it, and with a finger. */
  beside: { mouse: 0.8, touch: 2.5 },
  /** Whoever is so near to a house that catches fire is startled, m, and so many show it. */
  startles: [26, 3],
} as const;

export class ToolsState {
  on: Tool | null = null;
  /** What some of them do with a click, once it has loaded, and the last click that came sooner. */
  calls: typeof CallsModule | undefined;
  early: (() => void) | undefined;
}

/** The tools whose clicks do. */
const CALLED: ReadonlySet<Tool> = new Set(['lightning', 'letout', 'farm', 'kites']);

/** Fetches that; anew with the next click if it didn't come. */
const loadCalls = (tools: ToolsState) =>
  import('./calls').then(
    (calls) => void (tools.calls = calls),
    () => {},
  );

/** Whether a click could set that off now: in today's city, with no story on; and most only where life goes on. */
const works = (atlas: AtlasState, tool: Tool) =>
  stormsHere(atlas) && (tool === 'brownout' ? atlas.life.enabled : lifeActive(atlas));

const say = (
  atlas: AtlasState,
  said?: ToolSaid,
  place?: ToolChange['place'],
  more?: Pick<ToolChange, 'moment' | 'of'>,
) =>
  atlas.emit('toolchange', {
    on: atlas.tools.on,
    ...(said && { said }),
    ...(place && { place }),
    ...more,
    ...(stillWaits(atlas) && { waits: true }),
  });
/** Whether what a click asked for is still to happen, there and then. */
const stillWaits = ({ jumps, orders, tools }: AtlasState) =>
  !!jumps.waits || jumps.later.length > 0 || orders.waiting.some(({ kind }) => kind === tools.on);

export const setTool = (atlas: AtlasState, tool: Tool | null) => {
  const { tools, mains, canvas, pointer } = atlas;
  if (tool === tools.on || (tool && !works(atlas, tool))) return;
  // The blocks were only dark for as long as somebody was at it. A fire is for its crew.
  if (tools.on === 'brownout' && mains.power?.release(performance.now(), !lifeActive(atlas)))
    atlas.drawDirty = true;
  tools.on = tool;
  if (tool && !tools.calls) void loadCalls(tools);
  atlas.jumps.clear();
  // A strike that waits for its turn doesn't come down any more; one that did runs its course.
  atlas.strikes.waits = undefined;
  dropHold(atlas);
  // A click means one thing at a time, and the little cloud would have the first.
  if (tool && !sendCloudOff(atlas)) atlas.answers.clouds?.drop();
  canvas.style.cursor = pointer.hoverCursor = tool ? TOOL_CURSOR : '';
  say(atlas);
};

/** The sun is high enough for kites by then, on the shortest day too, min past midnight. */
const KITES_FROM = 7 * 60;

/** Another year, a story or a map without life puts it away. */
export const stepTools = (atlas: AtlasState) => {
  const { on } = atlas.tools;
  if (on && !works(atlas, on)) setTool(atlas, null);
  if (!lifeActive(atlas) || !stormsHere(atlas)) {
    atlas.orders.waiting = [];
    atlas.strikes.clear();
    atlas.jumps.clear();
  }
  const now = performance.now();
  stepJump(atlas, now, () => say(atlas, 'none'));
  stepOrders(atlas, now, (said, place) => say(atlas, said, place));
  const { tools } = atlas;
  tools.calls?.stepStrikes(atlas, now, (said) => tools.on === 'lightning' && say(atlas, said));
};

/** A click, or a tap, while one of them is on. */
export const useTool = (
  atlas: AtlasState,
  point: readonly [number, number],
  pointerType: string,
) => {
  const { tools, camera, mains, fire, travel } = atlas;
  const { on } = tools;
  if (!on || atlas.lost || atlas.destroyed || travel.flight || !works(atlas, on)) return;
  const [lng, lat] = groundAt(atlas, footOf(atlas, point));
  if (camera.zoom < TOOLS.zoom[on]) {
    flyTo(atlas, { lng, lat, zoom: TOOLS.near });
    return say(atlas, 'nearer');
  }
  const now = performance.now();
  if (on === 'brownout') {
    const { power } = mains;
    const outage = power?.darken([lng, lat], streetsAround(atlas), now, !lifeActive(atlas));
    if (!outage) return;
    atlas.drawDirty = true;
    const dark = outage.back === undefined;
    reportOutage(atlas, dark, outage);
    return say(atlas, dark ? 'dark' : 'lit');
  }
  if (on === 'rain') return say(atlas, parkCloud(atlas, [lng, lat]));
  const { calls } = tools;
  if (!calls && CALLED.has(on)) {
    // The first click may be sooner than that. On a map that has moved it would come down elsewhere.
    const { lng: x, lat: y, zoom } = camera;
    const early = (tools.early = () => {
      if (tools.early !== early || tools.on !== on || atlas.destroyed) return;
      tools.early = undefined;
      if (!tools.calls) return say(atlas, 'loaded');
      const { lng, lat, zoom: now } = atlas.camera;
      if (lng === x && lat === y && now === zoom) useTool(atlas, point, pointerType);
    });
    void loadCalls(tools).then(early);
    return;
  }
  if (on === 'lightning')
    return calls!.callStrike(atlas, point, pointerType, (said) => say(atlas, said));
  if (on === 'letout')
    return calls!.callLetOut(atlas, [lng, lat], now, (said, more) =>
      say(atlas, said, undefined, more),
    );
  if (on === 'farm')
    return calls!.callFarm(atlas, [lng, lat], now, (said, more) =>
      say(atlas, said, undefined, more),
    );
  if (isOrder(on)) {
    // Nobody sells anything in a storm, or flies a kite in the rain.
    const { weather } = atlas;
    if (on === 'vendor' ? weather.stormy : on === 'kites' && weather.raining)
      return say(atlas, 'storm');
    const add = (then: number) => atlas.orders.add(on, [lng, lat], then);
    const moment = on === 'kites' && calls!.morningFor(atlas, KITES_FROM);
    if (moment) {
      jump(atlas, moment, now, add);
      return say(atlas, 'jump', undefined, { moment });
    }
    add(now);
    return say(atlas);
  }
  const reach = TOOLS.beside[pointerType === 'mouse' ? 'mouse' : 'touch'];
  const did = fire.fires?.light([lng, lat], reach * characterMeters(camera), {
    time: atlas.people.lifePause.time,
    wind: fanning(atlas, now),
  });
  if (!did) return;
  if (did === 'caught') {
    atlas.drawDirty = true;
    atlas.emit('interact', { kind: 'fire', did: 'catches', lng, lat });
    feelAt(atlas, [lng, lat], ['scared', 'gossip'], ...TOOLS.startles);
  }
  say(atlas, did === 'burns' ? undefined : did);
};
