/** Separate population: never enters ordinary mover RNG, scenes, queues or reservations. */
import {
  DIALOGUE_WEATHER,
  SPEECH_ZOOM,
  type DialogueChoice,
  type EmojiMood,
  type GreetingPeriods,
  type PeddlerConfig,
  type PeddlerHours,
  type PeddlerProp,
} from '@atlas/shared';
import { EXTENT, tileToLngLat, lngLatToTile, sidewalkLine } from '../raster/tile-space';
import type { TileId } from '../tiles';
import { LifeLine, SITE_STRIDE, type LifeGeometry } from './geometry';
import {
  hotAt,
  inHours,
  MAX_TILE_AGENTS,
  umbrellaShare,
  UMBRELLA,
  RUN,
  HEAT,
  SHELTER_DEPARTURE,
  DEFAULT_ROAD_WIDTH_M,
} from './config';
import {
  PolygonIndex,
  bodyCorners,
  bodiesOverlap,
  sweptBodyOverlap,
  type Body,
  type Point,
} from './occupancy';
import { stripRing } from './terrain';
import { FIGURE_SIZE_M, type PersonLook } from './people';
import { random, hashString } from './random';
import { isPeddlerCart, peddlerCartOffset, Paint, VEHICLES } from './vehicles';
import type { LifeEnv, VisibleAgent } from './simulate';
import { PeddlerCaller } from './peddler-calls';
import { PeddlerEmojiObserver, type EmojiObservation } from './emoji';
import { PUFF, puffLook } from './exhaust';
import type { Sent } from './called-vendors';

/**
 * Stretches of line tested per step while new tiles' vendor routes are worked out. A view's
 * worth takes seconds of work: at once, it held every agent still while the map started.
 */
export const PEDDLER_ROUTE_WORK = 600;

/** They come faster when somebody waits for them, m/s. */
const SENT_PACE = 1.7;

export type PeddlerSignals = Pick<
  LifeEnv,
  'minutes' | 'rain' | 'sunAltitude' | 'windPreset' | 'wind' | 'pointer' | 'emojiView' | 'emojiTime'
> & { wet: boolean; zoom?: number };
export function peddlerWindow(config: PeddlerConfig, minutes: number | undefined) {
  if (minutes === undefined) return;
  const hours = Array.isArray(config.hours) ? config.hours : [config.hours];
  const window = hours.find((h) => inHours(minutes, [h.from * 60, h.to * 60]));
  if (!window) return;
  const elapsed = (minutes - window.from * 60 + 1440) % 1440;
  const duration = (window.to - window.from + 24) % 24 || 24;
  return { window, elapsed, progress: elapsed / (duration * 60) };
}
export function peddlerShare(config: PeddlerConfig, env: PeddlerSignals) {
  if (env.windPreset === 'storm') return 0;
  const shares: number[] = [];
  if (env.wet) shares.push(config.weather?.rain ?? config.share ?? 1);
  if (hotAt(env.minutes, env.rain, env.sunAltitude))
    shares.push(config.weather?.heat ?? config.share ?? 1);
  if (env.windPreset === 'gusty') shares.push(config.weather?.wind ?? config.share ?? 1);
  return shares.length ? Math.min(...shares) : (config.share ?? 1);
}
/** No canopy stays open in such a wind. */
const blows = ({ windPreset }: PeddlerSignals) => windPreset === 'gusty' || windPreset === 'storm';
/** Whether the parasol of a cart that has one for the sun is up: against that, and in the rain. */
const parasolUp = ({ parasol }: PeddlerConfig, env: PeddlerSignals) =>
  !!parasol && !blows(env) && (env.rain > 0 || (env.sunAltitude ?? -90) >= UMBRELLA.sunFrom);
export function peddlerBodies(prop: PeddlerProp, p: Point, hx: number, hy: number): Body[] {
  const body = { ...p, hx, hy, length: 1, width: 1 };
  if (!isPeddlerCart(prop)) {
    const width = Math.max(1, FIGURE_SIZE_M[prop]);
    return [{ ...body, length: width, width }];
  }
  const spec = VEHICLES[prop],
    offset = peddlerCartOffset(prop);
  return [
    body,
    {
      ...body,
      x: p.x + hx * offset,
      y: p.y + hy * offset,
      length: spec.length,
      width: Math.max(1, spec.width),
    },
  ];
}
/** Where a cart's parasol is, about as large as it is drawn (drawings/movers/lay.ts `PARASOL`). */
export const parasolBody = (p: Point, hx: number, hy: number): Body => ({
  ...{ x: p.x + hx * 2.2, y: p.y + hy * 2.2, hx, hy },
  ...{ length: 3, width: 3 },
});
function turnaroundBody(prop: PeddlerProp, p: Point): Body {
  const radial = Math.max(
    ...peddlerBodies(prop, p, 1, 0)
      .flatMap((body) => bodyCorners(body))
      .map((corner) => Math.hypot(corner.x - p.x, corner.y - p.y)),
  );
  return { ...p, hx: 1, hy: 0, length: radial * 2, width: radial * 2 };
}
export type PeddlerRoute = {
  a: Point;
  b: Point;
  hx: number;
  hy: number;
  length: number;
  line: number;
  exitA: boolean;
  exitB: boolean;
  exitDistance: number;
  site?: Point;
};
type Leg = { route: PeddlerRoute; from: number; to: number };
type WeatherVisit = {
  kind: 'shelter' | 'shade';
  phase: 'approach' | 'stay' | 'return';
  legs: Leg[];
  trail: Leg[];
  index: number;
  release?: number;
  fallback: boolean;
};
/** Where a vendor who was asked to stop puts everything down, and how many they have served there. */
export type Stand = { distance: number; ready: boolean; served: number };
export type PeddlerOwner = {
  x: number;
  y: number;
  hx: number;
  hy: number;
  config: PeddlerConfig;
  seed: number;
  rank: number;
  umbrellaRank: number;
  rng: () => number;
  route: PeddlerRoute;
  distance: number;
  dir: 1 | -1;
  walked: number;
  pause: number;
  nextCall: number;
  effectClock: number;
  leaving: boolean;
  callToken: number;
  lastCall: number;
  canopy: number;
  window?: PeddlerHours;
  waiting: number;
  transitionWait: number;
  identity: string;
  resumeToken: number;
  sheltered: boolean;
  shaded: boolean;
  visit?: WeatherVisit;
  shelterAttempt: boolean;
  puff?: { x: number; y: number; at: number };
  /** They were asked to call, and how they take it. */
  hailed?: EmojiMood;
  stand?: Stand;
  /** A visitor called them, and there they go (life/called-vendors.ts). */
  sent?: Sent;
};
export type PeddlerSlot = {
  config: PeddlerConfig;
  seed: number;
  rank: number;
  births: number;
  owner?: PeddlerOwner;
  /** Of whoever was called: nobody comes after them. */
  sent?: true;
};
/**
 * What a longer sweep along the same line was already found clear of, so a part of it need not
 * ask again. `safe` adds to it.
 */
export type SweepCleared = {
  /** The tile's own obstacles. */
  own: boolean;
  /** A bit per index of the ground `PeddlerContext.safe` reads, in its own order. */
  ground: number;
};
export type PeddlerContext = {
  tile: TileId;
  geo: LifeGeometry;
  perMeter: number;
  seed: number;
  /** Metric swept static clearance, including uncut carriageways and neighboring tiles. */
  safe: (from: readonly Body[], to: readonly Body[], cleared?: SweepCleared) => boolean;
  /**
   * What is left of this step for working out new routes, in stretches tested; shared by every
   * tile, and spent as they go. Without it a tile's routes are worked out at once.
   */
  routeWork?: { left: number };
  /** Read-only ordinary queries; peddlers cannot alter ordinary reservations. */
  /** With `near` (metres, this tile's frame), bodies that cannot reach that box may be left out. */
  ordinary: (near?: BodyBox) => readonly Body[];
  held?: (owner: PeddlerOwner) => boolean;
  forget?: (owner: PeddlerOwner) => void;
  generation?: number;
};

function clipSegment(
  a: Point,
  b: Point,
  low: number,
  high: number,
  site?: Point,
  radius = Infinity,
): [Point, Point] | undefined {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  let from = 0,
    to = 1;
  for (const [p, d] of [
    [a.x, dx],
    [a.y, dy],
  ] as const) {
    if (!d) {
      if (p < low || p > high) return;
      continue;
    }
    const aa = (low - p) / d,
      bb = (high - p) / d;
    from = Math.max(from, Math.min(aa, bb));
    to = Math.min(to, Math.max(aa, bb));
  }
  if (site) {
    const x = a.x - site.x,
      y = a.y - site.y,
      qa = dx * dx + dy * dy,
      qb = 2 * (x * dx + y * dy),
      qc = x * x + y * y - radius * radius,
      disc = qb * qb - 4 * qa * qc;
    if (disc < 0 || !qa) return;
    from = Math.max(from, (-qb - Math.sqrt(disc)) / (2 * qa));
    to = Math.min(to, (-qb + Math.sqrt(disc)) / (2 * qa));
  }
  if (to - from <= 1e-6) return;
  return [
    { x: a.x + dx * from, y: a.y + dy * from },
    { x: a.x + dx * to, y: a.y + dy * to },
  ];
}

/** A box in metres. */
export type BodyBox = { x0: number; y0: number; x1: number; y1: number };
/** Everything `bodies` can touch, with room for the 0.1 m clearance of an overlap test. */
function bodyBox(bodies: readonly Body[]): BodyBox {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const b of bodies) {
    const reach = (b.length + b.width) / 2 + 0.5;
    box.x0 = Math.min(box.x0, b.x - reach);
    box.y0 = Math.min(box.y0, b.y - reach);
    box.x1 = Math.max(box.x1, b.x + reach);
    box.y1 = Math.max(box.y1, b.y + reach);
  }
  return box;
}

export class PeddlerPopulation {
  readonly slots: PeddlerSlot[];
  private readonly routes = new Map<PeddlerConfig, PeddlerRoute[]>();
  private readonly building = new Map<PeddlerConfig, Generator<void, PeddlerRoute[], void>>();
  private readonly obstacles = new PolygonIndex();
  private readonly streetIds?: Set<number>;
  private readonly restrictedLineIds: ReadonlySet<number>;
  readonly caller: PeddlerCaller;
  readonly emoji = new PeddlerEmojiObserver();
  constructor(
    readonly context: PeddlerContext,
    readonly configs: readonly PeddlerConfig[],
    readonly presentation: {
      dialogue?: readonly DialogueChoice[];
      periods?: Readonly<GreetingPeriods>;
      emoji?: boolean;
    } = {},
  ) {
    this.caller = new PeddlerCaller(presentation.dialogue, presentation.periods);
    const { geo, perMeter } = context;
    this.streetIds = geo.peddlerStreetIds && new Set(geo.peddlerStreetIds);
    this.restrictedLineIds = new Set(geo.vendorRestrictedLineIds);
    for (const area of geo.areas ?? [])
      if (area.kind === 'peddler-exclusion')
        this.obstacles.add(
          area.rings.map((ring) => ring.map((p) => ({ x: p.x / perMeter, y: p.y / perMeter }))),
        );
    for (let line = 0; line < geo.obstacleClosed.length; line++) {
      const points: Point[] = [];
      for (let v = geo.obstacleStarts[line]!; v < geo.obstacleStarts[line + 1]!; v++)
        points.push({
          x: geo.obstacles[v * 2]! / perMeter,
          y: geo.obstacles[v * 2 + 1]! / perMeter,
        });
      if (geo.obstacleClosed[line] && points.length >= 3) this.obstacles.add([points]);
      else
        for (let i = 1; i < points.length; i++) {
          const ring = stripRing(points[i - 1]!, points[i]!, 0.1);
          if (ring.length) this.obstacles.add([ring]);
        }
    }
    this.slots = configs.flatMap((config) =>
      Array.from({ length: config.perTile }, (_, i) => {
        const seed =
          (context.seed ^ hashString(config.id) ^ Math.imul(i + 1, 0x51ed270b) ^ 0x6a09e667) >>> 0;
        return { config, seed, rank: random(seed)(), births: 0 };
      }),
    );
  }
  get owners(): PeddlerOwner[] {
    return this.slots.flatMap((s) => (s.owner ? [s.owner] : []));
  }
  clear() {
    for (const slot of this.slots) this.remove(slot);
  }
  hide(owner?: PeddlerOwner) {
    for (const p of owner ? [owner] : this.owners) {
      this.caller.hide(p);
      this.emoji.forget(p);
    }
  }
  private remove(slot: PeddlerSlot) {
    if (slot.owner) {
      slot.owner.stand = undefined;
      this.context.forget?.(slot.owner);
      this.caller.forget(slot.owner);
      this.emoji.forget(slot.owner);
    }
    slot.owner = undefined;
  }
  private safe(
    config: PeddlerConfig,
    a: Point,
    b: Point,
    hx: number,
    hy: number,
    site?: Point,
    cleared?: SweepCleared,
  ) {
    const from = peddlerBodies(config.prop, a, hx, hy),
      to = peddlerBodies(config.prop, b, hx, hy);
    if (
      site &&
      config.near &&
      [...from, ...to].some((body) =>
        bodyCorners(body).some(
          (corner) => Math.hypot(corner.x - site.x, corner.y - site.y) > config.near!.reach + 1e-6,
        ),
      )
    )
      return false;
    if (!cleared?.own) {
      if (
        this.obstacles.polygons.length &&
        from.some((body, i) => this.obstacles.sweptHits(body, to[i]!))
      )
        return false;
      if (cleared) cleared.own = true;
    }
    return this.context.safe(from, to, cleared);
  }
  /** The configured routes, or undefined while this step's share of the work ran out first. */
  routesFor(config: PeddlerConfig): PeddlerRoute[] | undefined {
    const cached = this.routes.get(config);
    if (cached) return cached;
    let work = this.building.get(config);
    if (!work) this.building.set(config, (work = this.routeSteps(config)));
    const budget = this.context.routeWork;
    for (;;) {
      if (budget && budget.left <= 0) return undefined;
      const result = work.next();
      if (result.done) {
        this.building.delete(config);
        this.routes.set(config, result.value);
        return result.value;
      }
      if (budget) budget.left--;
    }
  }
  /** Yields after each stretch it tests: a tile's worth is far too much for one step. */
  private *routeSteps(config: PeddlerConfig): Generator<void, PeddlerRoute[], void> {
    const { geo, perMeter } = this.context,
      routes: PeddlerRoute[] = [];
    const sites: (Point | undefined)[] = config.near ? [] : [undefined];
    if (config.near)
      for (let s = 0; s < geo.sites.length; s += SITE_STRIDE)
        if (geo.sites[s + 2] === (config.near.kind === 'terminal' ? 1 : 0))
          sites.push({ x: geo.sites[s]! / perMeter, y: geo.sites[s + 1]! / perMeter });
    const radial = isPeddlerCart(config.prop)
      ? Math.hypot(peddlerCartOffset(config.prop) + VEHICLES[config.prop].length / 2, 0.5)
      : Math.max(1, FIGURE_SIZE_M[config.prop]) / Math.SQRT2;
    type Stretch = {
      a: Point;
      b: Point;
      line: number;
      site: Point | undefined;
      exitA: boolean;
      exitB: boolean;
      depth: number;
      // What the stretch this is half of was clear of, each way: a half sweeps a part of its ground.
      there: SweepCleared;
      back: SweepCleared;
    };
    const stretches: Stretch[] = [];
    // The longest clear stretches of a line: one that is blocked is halved, its near half first.
    const test = ({ a, b, line, site, exitA, exitB, depth, there, back }: Stretch) => {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 0.1) return;
      const hx = (b.x - a.x) / length,
        hy = (b.y - a.y) / length;
      if (
        this.safe(config, a, b, hx, hy, site, there) &&
        this.safe(config, b, a, -hx, -hy, site, back)
      ) {
        // A straight corridor can fit the cart while trapping its turnaround beside a road.
        for (const point of [a, b]) {
          const envelope = turnaroundBody(config.prop, point);
          if (this.obstacles.hits([envelope]) || !this.context.safe([envelope], [envelope])) return;
        }
        routes.push({ a, b, hx, hy, length, line, site, exitA, exitB, exitDistance: Infinity });
        return;
      }
      if (depth >= 12 || length < 2) return;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        half = { line, site, depth: depth + 1 };
      stretches.push(
        { ...half, a: mid, b, exitA: false, exitB, there, back },
        { ...half, a, b: mid, exitA, exitB: false, there: { ...there }, back: { ...back } },
      );
    };
    const candidates: { points: Point[]; line: number; width: number }[] = [];
    for (let line = 0; line < geo.kinds.length; line++) {
      if (this.restrictedLineIds.has(geo.lineIds?.[line] ?? -1)) continue;
      const points = Array.from({ length: geo.starts[line + 1]! - geo.starts[line]! }, (_, i) => {
        const v = geo.starts[line]! + i;
        return { x: geo.coords[v * 2]!, y: geo.coords[v * 2 + 1]! };
      });
      if (
        config.lines.includes('street') &&
        geo.kinds[line]! <= LifeLine.roadMinor &&
        (!this.streetIds || this.streetIds.has(geo.lineIds?.[line] ?? -1))
      ) {
        // Illustrative street-side corridors, with the whole cart/carrier outside the curb.
        // These are peddler routes, not claims that an unmapped sidewalk exists.
        const offset = ((geo.widths[line] || DEFAULT_ROAD_WIDTH_M) / 2 + radial + 0.3) * perMeter;
        for (const side of [-1, 1])
          candidates.push({
            points: sidewalkLine(points, offset * side),
            line: -(line * 2 + (side === -1 ? 1 : 2)),
            width: 0,
          });
      } else if (
        config.lines.some((kind) => kind !== 'street' && geo.kinds[line] === LifeLine[kind])
      )
        candidates.push({ points, line, width: geo.widths[line]! });
    }
    for (const { points, line, width } of candidates) {
      if (
        width > 0 &&
        width <
          Math.max(
            1,
            isPeddlerCart(config.prop) ? VEHICLES[config.prop].width : FIGURE_SIZE_M[config.prop],
          ) +
            0.1
      )
        continue;
      for (let v = 0; v + 1 < points.length; v++) {
        const a = { x: points[v]!.x / perMeter, y: points[v]!.y / perMeter },
          b = { x: points[v + 1]!.x / perMeter, y: points[v + 1]!.y / perMeter };
        for (const site of sites) {
          const clip = clipSegment(
            a,
            b,
            radial,
            EXTENT / perMeter - radial,
            site,
            (config.near?.reach ?? Infinity) - radial,
          );
          if (!clip) continue;
          stretches.push({
            a: clip[0],
            b: clip[1],
            line,
            site,
            exitA: v === 0 || Math.hypot(clip[0].x - a.x, clip[0].y - a.y) > 1e-6,
            exitB: v + 2 === points.length || Math.hypot(clip[1].x - b.x, clip[1].y - b.y) > 1e-6,
            depth: 0,
            there: { own: false, ground: 0 },
            back: { own: false, ground: 0 },
          });
          for (let next = stretches.pop(); next; next = stretches.pop()) {
            test(next);
            yield;
          }
        }
      }
    }
    // Cache a breadth-first distance in route transitions to a real/permitted exit.
    // Match the movement join tolerance without merging distinct endpoint positions.
    const neighbors = routes.map(() => new Set<number>()),
      buckets = new Map<string, { point: Point; route: number }[]>(),
      join = 0.02;
    routes.forEach((route, index) => {
      for (const point of [route.a, route.b]) {
        const x = Math.floor(point.x / join),
          y = Math.floor(point.y / join);
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++)
            for (const other of buckets.get(`${x + dx}:${y + dy}`) ?? [])
              if (
                other.route !== index &&
                Math.hypot(point.x - other.point.x, point.y - other.point.y) < join
              ) {
                neighbors[index]!.add(other.route);
                neighbors[other.route]!.add(index);
              }
        const key = `${x}:${y}`,
          entries = buckets.get(key) ?? [];
        entries.push({ point, route: index });
        buckets.set(key, entries);
      }
    });
    const queue: number[] = [];
    routes.forEach((route, index) => {
      if (route.exitA || route.exitB) {
        route.exitDistance = 0;
        queue.push(index);
      }
    });
    for (let read = 0; read < queue.length; read++)
      for (const index of neighbors[queue[read]!]!)
        if (routes[index]!.exitDistance === Infinity) {
          routes[index]!.exitDistance = routes[queue[read]!]!.exitDistance + 1;
          queue.push(index);
        }
    return routes;
  }
  /** Whether they can go to `target`, or turn there: with `room`, only where all of a cart can swing round. */
  private fits(owner: PeddlerOwner, target: Point, hx = owner.hx, hy = owner.hy, room = true) {
    if (!this.safe(owner.config, owner, target, hx, hy, owner.route.site)) return false;
    const from = peddlerBodies(owner.config.prop, owner, hx, hy),
      to = peddlerBodies(owner.config.prop, target, hx, hy);
    for (const bodies of [
      this.context.ordinary(bodyBox([...from, ...to])),
      ...this.owners
        .filter((p) => p !== owner)
        .map((p) => peddlerBodies(p.config.prop, p, p.hx, p.hy)),
    ])
      if (
        from.some((body, i) => bodies.some((other) => sweptBodyOverlap(body, to[i]!, other, 0.1)))
      )
        return false;
    // A heading change is checked with a conservative rotation envelope, not a snapping shortcut.
    if (room && (hx !== owner.hx || hy !== owner.hy)) {
      const envelope = turnaroundBody(owner.config.prop, owner);
      if (
        !this.context.safe([envelope], [envelope]) ||
        this.obstacles.hits([envelope]) ||
        [
          ...this.context.ordinary(bodyBox([envelope])),
          ...this.owners
            .filter((p) => p !== owner)
            .flatMap((p) => peddlerBodies(p.config.prop, p, p.hx, p.hy)),
        ].some((b) => bodiesOverlap(envelope, b))
      )
        return false;
    }
    return true;
  }
  private visitPlan(owner: PeddlerOwner, kind: WeatherVisit['kind']): Leg[] | undefined {
    const { geo, perMeter } = this.context,
      covers: Point[] = [];
    if (kind === 'shelter') {
      for (let i = 0; i < geo.sites.length; i += SITE_STRIDE)
        if (geo.sites[i + 4] === 1)
          covers.push({ x: geo.sites[i]! / perMeter, y: geo.sites[i + 1]! / perMeter });
    } else {
      for (let i = 0; i < geo.perches.length; i += 2)
        covers.push({ x: geo.perches[i]! / perMeter, y: geo.perches[i + 1]! / perMeter });
    }
    const reach = kind === 'shelter' ? RUN.shelter.reach : HEAT.reach;
    const routes = this.routesFor(owner.config) ?? [],
      queue = [{ route: owner.route, at: owner.distance, cost: 0, legs: [] as Leg[] }];
    const seen = new Map<PeddlerRoute, Map<number, number>>();
    let best: { cost: number; legs: Leg[] } | undefined;
    // Bounded search of already checked configured routes; no off-line shelter connector.
    for (let scan = 0; scan < queue.length && scan < 128; scan++) {
      const node = queue[scan]!;
      const ends = seen.get(node.route) ?? new Map<number, number>();
      if (node.cost > reach || (ends.get(node.at) ?? Infinity) <= node.cost) continue;
      ends.set(node.at, node.cost);
      seen.set(node.route, ends);
      for (const cover of covers) {
        const distance = Math.max(
          0,
          Math.min(
            node.route.length,
            (cover.x - node.route.a.x) * node.route.hx + (cover.y - node.route.a.y) * node.route.hy,
          ),
        );
        const target = {
          x: node.route.a.x + node.route.hx * distance,
          y: node.route.a.y + node.route.hy * distance,
        };
        const cost = node.cost + Math.abs(distance - node.at);
        const dir = distance >= node.at ? 1 : -1;
        if (
          cost > reach ||
          cost >= (best?.cost ?? Infinity) ||
          Math.hypot(target.x - cover.x, target.y - cover.y) > 2
        )
          continue;
        if (
          !this.safe(
            owner.config,
            target,
            target,
            node.route.hx * dir,
            node.route.hy * dir,
            node.route.site,
          )
        )
          continue;
        best = { cost, legs: [...node.legs, { route: node.route, from: node.at, to: distance }] };
      }
      for (const end of [0, node.route.length]) {
        const point = end === 0 ? node.route.a : node.route.b,
          cost = node.cost + Math.abs(end - node.at);
        if (cost > reach || cost >= (best?.cost ?? Infinity)) continue;
        const legs = [...node.legs, { route: node.route, from: node.at, to: end }];
        for (const route of routes) {
          if (route === node.route) continue;
          if (Math.hypot(route.a.x - point.x, route.a.y - point.y) < 0.02)
            queue.push({ route, at: 0, cost, legs });
          else if (Math.hypot(route.b.x - point.x, route.b.y - point.y) < 0.02)
            queue.push({ route, at: route.length, cost, legs });
        }
      }
    }
    return best?.legs;
  }
  private beginVisit(owner: PeddlerOwner, kind: WeatherVisit['kind']) {
    const plan = this.visitPlan(owner, kind);
    if (!plan && kind === 'shade') return false;
    owner.visit = {
      kind,
      phase: 'approach',
      legs: plan ?? [
        { route: owner.route, from: owner.distance, to: owner.dir === 1 ? owner.route.length : 0 },
      ],
      trail: [],
      index: 0,
      fallback: !plan,
    };
    owner.pause = 0;
    return true;
  }
  private call(owner: PeddlerOwner, env: PeddlerSignals, eligible: boolean, hovered: boolean) {
    owner.pause = 5 + owner.rng() * 10;
    owner.nextCall = 40 + owner.rng() * 50;
    owner.callToken++;
    owner.lastCall = owner.effectClock;
    if (owner.config.prop === 'fry-cart')
      owner.puff = {
        x:
          owner.x +
          owner.hx * peddlerCartOffset('fry-cart') -
          owner.hy * (VEHICLES['fry-cart'].width / 2 + 0.4),
        y:
          owner.y +
          owner.hy * peddlerCartOffset('fry-cart') +
          owner.hx * (VEHICLES['fry-cart'].width / 2 + 0.4),
        at: owner.effectClock,
      };
    this.caller.step(owner, 0, env, eligible, hovered);
  }
  /** Asked by the visitor, they call right away. */
  private answer(owner: PeddlerOwner, env: PeddlerSignals, eligible: boolean, hovered: boolean) {
    const mood = owner.hailed!;
    owner.hailed = undefined;
    if (!owner.leaving) this.call(owner, env, eligible, hovered);
    this.caller.asked(owner);
    // What they think of it shows if they have nothing to say, or were asked again and again.
    if (mood !== 'happy' || !this.caller.cue(owner, env.zoom)) this.emoji.poke(owner, mood);
  }
  /** On to where they stop, or as far as they get. */
  private takeStand(owner: PeddlerOwner, stand: Stand, dt: number) {
    if (stand.ready) return;
    const left = stand.distance - owner.distance,
      distance = owner.distance + Math.sign(left) * Math.min(Math.abs(left), dt * 1.1),
      { a, hx, hy } = owner.route,
      target = { x: a.x + hx * distance, y: a.y + hy * distance };
    if (this.fits(owner, target)) {
      owner.walked += Math.abs(distance - owner.distance);
      Object.assign(owner, target, { distance, waiting: 0 });
    } else owner.waiting += dt;
    stand.ready = owner.waiting > 2 || Math.abs(stand.distance - owner.distance) < 1e-6;
    if (stand.ready) owner.waiting = 0;
  }
  private visitStep(
    owner: PeddlerOwner,
    dt: number,
    env: PeddlerSignals,
    eligible: boolean,
    hovered: boolean,
  ) {
    const visit = owner.visit!;
    if (visit.phase === 'stay') {
      if (visit.kind === 'shelter') {
        if (env.wet) {
          visit.release = undefined;
          return;
        }
        visit.release ??=
          SHELTER_DEPARTURE.first +
          owner.rng() * (SHELTER_DEPARTURE.last - SHELTER_DEPARTURE.first);
        visit.release -= dt;
        if (visit.release > 0) return;
        owner.sheltered = false;
        owner.resumeToken++;
        this.caller.step(owner, 0, env, eligible, hovered);
      } else {
        owner.pause = Math.max(0, owner.pause - dt);
        if (owner.pause > 0) return;
        owner.shaded = false;
      }
      visit.phase = 'return';
      visit.legs = visit.trail
        .slice()
        .reverse()
        .map((leg) => ({ route: leg.route, from: leg.to, to: leg.from }));
      visit.index = 0;
    }
    const leg = visit.legs[visit.index];
    if (!leg) {
      owner.visit = undefined;
      return;
    }
    const dir: 1 | -1 =
      leg.to >= owner.distance && owner.route === leg.route ? 1 : leg.to >= leg.from ? 1 : -1;
    const hx = leg.route.hx * dir,
      hy = leg.route.hy * dir;
    if (!this.fits(owner, owner, hx, hy)) return;
    owner.route = leg.route;
    owner.dir = dir;
    owner.hx = hx;
    owner.hy = hy;
    const current = Math.max(
      0,
      Math.min(
        leg.route.length,
        (owner.x - leg.route.a.x) * leg.route.hx + (owner.y - leg.route.a.y) * leg.route.hy,
      ),
    );
    // Along this leg, also if somebody is in the way right at its start.
    owner.distance = current;
    const distance =
      current + Math.sign(leg.to - current) * Math.min(Math.abs(leg.to - current), dt * 0.84);
    const target = {
      x: leg.route.a.x + leg.route.hx * distance,
      y: leg.route.a.y + leg.route.hy * distance,
    };
    if (!this.fits(owner, target)) return;
    owner.walked += Math.hypot(target.x - owner.x, target.y - owner.y);
    Object.assign(owner, target);
    owner.distance = distance;
    if (Math.abs(distance - leg.to) > 1e-6) return;
    if (visit.phase === 'approach') visit.trail.push(leg);
    visit.index++;
    if (visit.index < visit.legs.length) return;
    if (visit.phase === 'return') {
      owner.visit = undefined;
      return;
    }
    visit.phase = 'stay';
    if (visit.kind === 'shelter') owner.sheltered = !visit.fallback;
    else {
      owner.shaded = true;
      this.call(owner, env, eligible, hovered);
    }
  }
  /** Someone who begins `at` so many m along a route. */
  private ownerAt(
    { config, seed, rank, births }: PeddlerSlot,
    { route, dir, at }: { route: PeddlerRoute; dir: 1 | -1; at: number },
    window: PeddlerHours,
    rng: () => number,
  ): PeddlerOwner {
    return {
      x: route.a.x + route.hx * at,
      y: route.a.y + route.hy * at,
      hx: route.hx * dir,
      hy: route.hy * dir,
      config,
      seed,
      rank,
      umbrellaRank: rng(),
      rng,
      route,
      dir,
      distance: at,
      walked: 0,
      pause: 0,
      nextCall: 40 + rng() * 50,
      effectClock: 0,
      leaving: false,
      callToken: 0,
      lastCall: 0,
      canopy: 0,
      window,
      waiting: 0,
      transitionWait: 0,
      identity: `${this.context.generation ?? 0}:${this.context.tile.z}/${this.context.tile.x}/${this.context.tile.y}:${config.id}:${seed}:${births}`,
      resumeToken: 0,
      sheltered: false,
      shaded: false,
      shelterAttempt: false,
    };
  }
  /** One whom a visitor called comes along `way`, m along its route, if there is room where they step out. */
  send(
    config: PeddlerConfig,
    { route, from, to }: { route: PeddlerRoute; from: number; to: number },
    nth: number,
  ): PeddlerSlot | undefined {
    const seed = (this.context.seed ^ hashString(`called/${config.id}/${nth}`)) >>> 0;
    // They show however few people are out.
    const slot: PeddlerSlot = { config, seed, rank: 0, births: 1, sent: true };
    const [window] = [config.hours].flat();
    const owner = this.ownerAt(slot, { route, dir: to > from ? 1 : -1, at: from }, window!, random(seed)); // prettier-ignore
    // Their canopy is up from the start, if they need it.
    Object.assign(owner, { umbrellaRank: 0, shelterAttempt: true, sent: { to } });
    if (!this.fits(owner, owner)) return;
    slot.owner = owner;
    this.slots.push(slot);
    return slot;
  }
  dropSent(slot: PeddlerSlot) {
    this.remove(slot);
    const at = this.slots.indexOf(slot);
    if (at >= 0) this.slots.splice(at, 1);
  }
  /** On to where somebody called for them. */
  private comeOver(owner: PeddlerOwner, { to }: Sent, dt: number) {
    const left = to - owner.distance,
      distance = owner.distance + Math.sign(left) * Math.min(Math.abs(left), dt * SENT_PACE),
      { a, hx, hy } = owner.route,
      target = { x: a.x + hx * distance, y: a.y + hy * distance };
    if (this.fits(owner, target)) {
      owner.walked += Math.abs(distance - owner.distance);
      Object.assign(owner, target, { distance, waiting: 0 });
    } else owner.waiting += dt;
  }
  step(dt: number, env: PeddlerSignals, ordinaryPopulation: number) {
    let count = this.owners.length;
    if (
      !count &&
      !this.slots.some(
        (slot) =>
          !slot.owner &&
          peddlerWindow(slot.config, env.minutes) &&
          slot.rank < peddlerShare(slot.config, env) &&
          env.rain < DIALOGUE_WEATHER.heavyRain &&
          ordinaryPopulation < MAX_TILE_AGENTS,
      )
    )
      return;
    const pointer = env.pointer && lngLatToTile(this.context.tile, ...env.pointer.lngLat);
    const hovered = (owner: PeddlerOwner) =>
      !!pointer &&
      (owner.x * this.context.perMeter - pointer.x) ** 2 +
        (owner.y * this.context.perMeter - pointer.y) ** 2 <=
        (3 * env.pointer!.cellMeters * this.context.perMeter) ** 2;
    const eligible = (owner: PeddlerOwner) => {
      if ((env.zoom ?? 0) < SPEECH_ZOOM) return false;
      const bounds = env.emojiView?.bounds;
      if (!bounds) return true;
      const [lng, lat] = tileToLngLat(this.context.tile, {
        x: owner.x * this.context.perMeter,
        y: owner.y * this.context.perMeter,
      });
      return lng >= bounds[0] && lng <= bounds[2] && lat >= bounds[1] && lat <= bounds[3];
    };
    for (const slot of this.slots) {
      const window = peddlerWindow(slot.config, env.minutes),
        share = peddlerShare(slot.config, env);
      if (
        !slot.owner &&
        !slot.sent &&
        window &&
        slot.rank < share &&
        env.rain < DIALOGUE_WEATHER.heavyRain &&
        count + ordinaryPopulation < MAX_TILE_AGENTS
      ) {
        const known = this.routesFor(slot.config);
        if (!known) continue;
        const routes = known.filter((route) => route.exitA || route.exitB),
          rng = random(slot.seed ^ Math.imul(++slot.births, 0x85ebca6b));
        const first = Math.floor(rng() * routes.length);
        for (let trial = 0; trial < Math.min(8, routes.length); trial++) {
          const route = routes[(first + trial) % routes.length]!,
            dir = rng() < 0.5 && route.exitA ? 1 : route.exitB ? -1 : 1;
          const owner = this.ownerAt(
            slot,
            { route, dir, at: dir === 1 ? 0 : route.length },
            window.window,
            rng,
          );
          if (this.fits(owner, owner)) {
            slot.owner = owner;
            count++;
            break;
          }
        }
      }
      const owner = slot.owner;
      if (!owner) continue;
      if (owner.sent ? env.windPreset === 'storm' : !window || slot.rank >= share)
        owner.leaving = true;
      this.caller.step(owner, env.emojiTime?.dt ?? dt, env, eligible(owner), hovered(owner));
      if (owner.hailed) this.answer(owner, env, eligible(owner), hovered(owner));
      if (owner.leaving || (env.wet && !owner.sent)) owner.stand = undefined;
      if (this.context.held?.(owner)) continue;
      owner.effectClock += dt;
      if (owner.puff) {
        if (owner.effectClock - owner.puff.at >= PUFF.life[0]) owner.puff = undefined;
        else {
          const carried = PUFF.drift * PUFF.steady * dt;
          owner.puff.x += (env.wind?.dir[0] ?? 0) * (env.wind?.strength ?? 0) * carried;
          owner.puff.y +=
            (env.wind?.dir[1] ?? -1) * Math.max(0.15, env.wind?.strength ?? 0) * carried;
        }
      }
      owner.window = window?.window ?? owner.window;
      const open =
        (!isPeddlerCart(owner.config.prop) || owner.config.prop === 'box-cart') &&
        !blows(env) &&
        (parasolUp(owner.config, env) ||
          owner.umbrellaRank < umbrellaShare(env.rain, env.sunAltitude ?? -90));
      owner.canopy = Math.max(0, Math.min(1, owner.canopy + (open ? 1 : -1) * dt));
      if (owner.leaving || owner.stand) {
        owner.visit = undefined;
        owner.sheltered = owner.shaded = false;
        if (owner.stand) {
          this.takeStand(owner, owner.stand, dt);
          continue;
        }
      } else if (owner.sent && !owner.sent.called) {
        this.comeOver(owner, owner.sent, dt);
        continue;
      } else {
        if (!env.wet) owner.shelterAttempt = false;
        if (env.wet && owner.canopy === 0 && !owner.shelterAttempt && !owner.visit) {
          owner.shelterAttempt = true;
          this.beginVisit(owner, 'shelter');
        }
        if (owner.visit) {
          this.visitStep(owner, dt, env, eligible(owner), hovered(owner));
          continue;
        }
      }
      if (owner.pause > 0 && !owner.leaving) {
        owner.pause = Math.max(0, owner.pause - dt);
        continue;
      }
      owner.nextCall -= dt;
      if (owner.nextCall <= 0 && !owner.leaving) {
        if (
          hotAt(env.minutes, env.rain, env.sunAltitude) &&
          !parasolUp(owner.config, env) &&
          this.beginVisit(owner, 'shade')
        )
          continue;
        this.call(owner, env, eligible(owner), hovered(owner));
        continue;
      }
      if (owner.transitionWait > 0) {
        owner.transitionWait = Math.max(0, owner.transitionWait - dt);
        if (owner.transitionWait > 0) continue;
      }
      const travel = dt * 1.2 * 0.7 * (env.wet && owner.canopy > 0 ? 0.8 : 1),
        distance = Math.max(0, Math.min(owner.route.length, owner.distance + travel * owner.dir)),
        target = {
          x: owner.route.a.x + owner.route.hx * distance,
          y: owner.route.a.y + owner.route.hy * distance,
        };
      if (!this.fits(owner, target)) {
        owner.waiting += dt;
        // Two carts nose to nose have no such room, and would stand there for good.
        const room = owner.waiting < 6;
        if (owner.waiting >= 2 && this.fits(owner, owner, -owner.hx, -owner.hy, room)) {
          owner.dir = owner.dir === 1 ? -1 : 1;
          owner.hx = -owner.hx;
          owner.hy = -owner.hy;
          owner.waiting = 0;
        }
        continue;
      }
      owner.waiting = 0;
      owner.walked += Math.hypot(target.x - owner.x, target.y - owner.y);
      Object.assign(owner, target);
      owner.distance = distance;
      if (distance > 1e-6 && distance < owner.route.length - 1e-6) continue;
      if (owner.leaving && (distance < 1e-6 ? owner.route.exitA : owner.route.exitB)) {
        this.remove(slot);
        count--;
        continue;
      }
      const next = (this.routesFor(owner.config) ?? []).flatMap((route) => {
        const atA = Math.hypot(route.a.x - owner.x, route.a.y - owner.y) < 0.02,
          atB = Math.hypot(route.b.x - owner.x, route.b.y - owner.y) < 0.02;
        if (!atA && !atB) return [];
        const dir: 1 | -1 = atA ? 1 : -1;
        return this.fits(owner, owner, route.hx * dir, route.hy * dir) ? [{ route, dir }] : [];
      });
      if (next.length) {
        const nearer = owner.leaving
            ? next.filter(
                ({ route }) =>
                  route.exitDistance < owner.route.exitDistance ||
                  (owner.route.exitDistance === 0 &&
                    route.exitDistance === 0 &&
                    route !== owner.route),
              )
            : next,
          best = owner.leaving
            ? nearer.reduce(
                (distance, { route }) => Math.min(distance, route.exitDistance),
                Infinity,
              )
            : 0,
          choices = owner.leaving
            ? nearer.length
              ? nearer.filter(({ route }) => route.exitDistance === best)
              : next.filter(({ route }) => route === owner.route)
            : next;
        if (!choices.length) {
          owner.transitionWait = 2;
          continue;
        }
        const chosen = choices[Math.floor(owner.rng() * choices.length)]!;
        if (owner.leaving && (chosen.dir === 1 ? chosen.route.exitA : chosen.route.exitB)) {
          this.remove(slot);
          count--;
          continue;
        }
        owner.route = chosen.route;
        owner.dir = chosen.dir;
        owner.distance = chosen.dir === 1 ? 0 : chosen.route.length;
        owner.hx = chosen.route.hx * chosen.dir;
        owner.hy = chosen.route.hy * chosen.dir;
      } else owner.transitionWait = 2;
    }
    const observations: EmojiObservation[] = this.owners.map((owner) => {
      const clock = peddlerWindow(owner.config, env.minutes),
        t = this.caller.state(owner);
      return {
        owner,
        subject: 'person',
        figure: 'adult',
        eligible: this.presentation.emoji !== false && eligible(owner),
        speaking: !!this.caller.cue(owner, env.zoom),
        peddler: {
          goods: owner.config.id,
          cart: isPeddlerCart(owner.config.prop),
          call: owner.config.call ?? 'voice',
          progress: clock?.progress ?? (owner.sent ? 0.5 : 1),
          elapsed: clock?.elapsed ?? 0,
          dawn: (owner.window?.from ?? 24) < 6,
          wrappingNight:
            !!owner.window &&
            owner.window.from > owner.window.to &&
            (env.minutes ?? 1440) < owner.window.to * 60,
          leaving: owner.leaving,
          umbrella: owner.canopy > 0,
          shade: owner.shaded,
          shelter: owner.sheltered,
          waitingNear: !!owner.config.near && owner.waiting > 3,
          sinceCall: owner.effectClock - owner.lastCall,
          resumeToken: owner.resumeToken,
          callToken: t.serial,
          hover: t.event === 'hover',
          heat: owner.config.emoji?.heat,
        },
      };
    });
    this.emoji.step(env.emojiTime?.dt ?? dt, env, observations);
  }
  visible(owner: PeddlerOwner, env: PeddlerSignals): VisibleAgent {
    const emoji = (env.zoom ?? 0) >= SPEECH_ZOOM ? this.emoji.cue(owner) : undefined;
    const { tile, perMeter } = this.context,
      at = (x: number, y: number) => tileToLngLat(tile, { x: x * perMeter, y: y * perMeter }),
      [lng, lat] = at(owner.x, owner.y),
      prop = owner.config.prop,
      carrier = isPeddlerCart(prop) ? 'adult' : prop;
    const look: PersonLook = {
      figure: carrier,
      paint: Paint.orange,
      lateral: 0,
      back: 0,
      flap: Math.floor(owner.walked / 0.6) % 2,
      ...(owner.stand?.ready && { pose: 'gesture' }),
    };
    if (!isPeddlerCart(prop) && owner.canopy > 0) {
      look.figure = 'umbrella';
      look.paint = Paint.graphite;
      look.canopy = { open: owner.canopy, figure: carrier, paint: Paint.orange };
    }
    const flicker =
      env.windPreset === 'gusty'
        ? 1 -
          Math.min(0.5, (env.wind?.strength ?? 0) * 0.25) *
            (0.5 + 0.5 * Math.sin(owner.effectClock * 11 + owner.seed))
        : 1;
    return {
      kind: 'person',
      lng,
      lat,
      ahead: at(owner.x + owner.hx, owner.y + owner.hy),
      side: at(owner.x - owner.hy, owner.y + owner.hx),
      people: [look],
      flap: look.flap,
      speech: emoji?.poke ? undefined : this.caller.cue(owner, env.zoom),
      emoji,
      paint: isPeddlerCart(prop)
        ? VEHICLES[prop].paints[owner.seed % VEHICLES[prop].paints.length]!
        : Paint.orange,
      peddler: {
        id: owner.config.id,
        label: owner.config.label,
        prop,
        parasol: prop === 'box-cart' ? owner.canopy : 0,
        lamp: owner.config.lamp && (env.sunAltitude ?? 0) < 0 ? flicker : 0,
        calls: owner.callToken + this.caller.state(owner).shouts,
        ...(owner.config.steam && { steams: true }),
        ...(owner.stand && {
          stand: {
            ready: owner.stand.ready,
            served: owner.stand.served,
            serves: owner.config.serves,
          },
        }),
      },
    };
  }
  visiblePuff(owner: PeddlerOwner, index: number): number[] {
    if (!owner.puff) return [];
    const [lng, lat] = tileToLngLat(this.context.tile, {
      x: owner.puff.x * this.context.perMeter,
      y: owner.puff.y * this.context.perMeter,
    });
    return [
      index,
      lng,
      lat,
      (owner.effectClock - owner.puff.at) / PUFF.life[0],
      puffLook('diesel', false),
    ];
  }
}
